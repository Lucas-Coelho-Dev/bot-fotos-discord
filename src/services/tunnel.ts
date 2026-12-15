import { startTunnel, Tunnel } from 'untun';
import { config } from '../config.js';
import { evaluateProbe, probeUrl, ProbeCounters, ProbeResult } from './urlProbe.js';

let activeTunnelUrl: string = '';
let tunnelInstance: Tunnel | null = null;
let retryTimer: NodeJS.Timeout | null = null;
let monitorTimer: NodeJS.Timeout | null = null;
let starting = false;
let shuttingDown = false;
let attempt = 0;
let probeCounters: ProbeCounters = { hardFailures: 0, dnsFailures: 0 };

const TUNNEL_START_TIMEOUT_MS = 20_000;
const TUNNEL_RETRY_INTERVAL_MS = 60_000;
const TUNNEL_MONITOR_INTERVAL_MS = 30_000;
const TUNNEL_PROBE_TIMEOUT_MS = 10_000;
const TUNNEL_PROBE_FAILURE_LIMIT = 2;
// Falhas só de DNS: ~10 minutos (20 × 30 s) antes de recriar o túnel.
const TUNNEL_DNS_FAILURE_LIMIT = 20;
const TUNNEL_PROBE_PATH = '/upload/__tunnel_probe__';
const PUBLIC_URL_WAIT_TIMEOUT_MS = 120_000;
const PUBLIC_URL_POLL_INTERVAL_MS = 250;
const FIXED_URL_MONITOR_INTERVAL_MS = 60_000;
const FIXED_URL_FAILURE_LIMIT = 3;
const FIXED_URL_DNS_FAILURE_LIMIT = 10;

// Monitoramento da URL fixa (PUBLIC_URL), por exemplo Tailscale Funnel ou
// túnel nomeado. A URL nunca muda; apenas registramos se está acessível.
let fixedUrlMonitorTimer: NodeJS.Timeout | null = null;
let fixedUrlReachable = true;

function localFallbackUrl(): string {
  return `http://localhost:${config.port}`;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`tempo limite de ${timeoutMs / 1000}s excedido`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function scheduleRetry(): void {
  if (shuttingDown || retryTimer || activeTunnelUrl) return;

  console.warn('🔄 Nova tentativa do túnel Cloudflare em 60 segundos.');
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void startTunnelAttempt();
  }, TUNNEL_RETRY_INTERVAL_MS);
}

function stopTunnelMonitor(): void {
  if (monitorTimer) {
    clearTimeout(monitorTimer);
    monitorTimer = null;
  }

  probeCounters = { hardFailures: 0, dnsFailures: 0 };
}

function describeProbeFailure(result: ProbeResult): string {
  if (result.ok) return '';
  if (result.kind === 'dns') return `o nome ainda não é encontrado no DNS (${result.detail})`;
  return result.detail;
}

function scheduleTunnelMonitor(): void {
  if (shuttingDown || monitorTimer || !activeTunnelUrl || !tunnelInstance) return;

  monitorTimer = setTimeout(() => {
    monitorTimer = null;
    void probeActiveTunnel();
  }, TUNNEL_MONITOR_INTERVAL_MS);
}

async function recycleTunnel(): Promise<void> {
  stopTunnelMonitor();

  const staleTunnel = tunnelInstance;
  tunnelInstance = null;
  activeTunnelUrl = '';

  if (staleTunnel) {
    await staleTunnel.close().catch(() => undefined);
  }

  if (!shuttingDown) {
    await startTunnelAttempt();
  }
}

async function probeActiveTunnel(): Promise<void> {
  if (shuttingDown || !activeTunnelUrl || !tunnelInstance) return;

  const checkedUrl = activeTunnelUrl;
  const result = await probeUrl(`${checkedUrl}${TUNNEL_PROBE_PATH}`, TUNNEL_PROBE_TIMEOUT_MS);

  if (activeTunnelUrl !== checkedUrl || shuttingDown) return;

  const hadFailures = probeCounters.hardFailures > 0 || probeCounters.dnsFailures > 0;
  const decision = evaluateProbe(probeCounters, result, {
    hardFailureLimit: TUNNEL_PROBE_FAILURE_LIMIT,
    dnsFailureLimit: TUNNEL_DNS_FAILURE_LIMIT,
  });
  probeCounters = decision.counters;

  if (result.ok) {
    if (hadFailures) console.log('✅ Túnel Cloudflare respondendo normalmente.');
  } else if (result.kind === 'dns') {
    // Normal logo após criar um túnel novo: o DNS demora para propagar.
    // Não recria o túnel por isso (geraria outro nome, também não propagado).
    if (probeCounters.dnsFailures === 1 || probeCounters.dnsFailures % 5 === 0) {
      console.warn(
        `⏳ O endereço do túnel ainda não aparece no DNS (${probeCounters.dnsFailures}/${TUNNEL_DNS_FAILURE_LIMIT}). ` +
        'Isso é comum nos primeiros minutos; o túnel não será recriado por isso.'
      );
    }
  } else {
    console.warn(
      `⚠️ Túnel Cloudflare não respondeu (${probeCounters.hardFailures}/${TUNNEL_PROBE_FAILURE_LIMIT}): ` +
      describeProbeFailure(result)
    );
  }

  if (decision.recycle) {
    console.warn('♻️ Túnel Cloudflare inválido; iniciando autorrecuperação.');
    await recycleTunnel();
    return;
  }

  scheduleTunnelMonitor();
}

async function startTunnelAttempt(): Promise<void> {
  if (starting || shuttingDown || activeTunnelUrl) return;

  starting = true;
  attempt += 1;
  console.log(`🚀 Iniciando túnel Cloudflare (tentativa ${attempt})...`);

  try {
    const candidate = await withTimeout(
      startTunnel({
        port: config.port,
        acceptCloudflareNotice: true,
      }),
      TUNNEL_START_TIMEOUT_MS
    );

    if (!candidate) {
      throw new Error('o processo do túnel não foi criado');
    }

    tunnelInstance = candidate;
    const url = await withTimeout(candidate.getURL(), TUNNEL_START_TIMEOUT_MS);

    if (shuttingDown) {
      await candidate.close();
      tunnelInstance = null;
      return;
    }

    activeTunnelUrl = url.replace(/\/$/, '');
    probeCounters = { hardFailures: 0, dnsFailures: 0 };
    console.log('\n======================================================');
    console.log('✨ TÚNEL CLOUDFLARE ATIVO (HTTPS GRÁTIS):');
    console.log(`👉 ${activeTunnelUrl}`);
    console.log('======================================================\n');
    scheduleTunnelMonitor();
  } catch (err) {
    console.error('❌ Falha ao iniciar túnel Cloudflare:', err);

    const failedTunnel = tunnelInstance;
    tunnelInstance = null;
    if (failedTunnel) {
      await failedTunnel.close().catch(() => undefined);
    }

    console.warn(`⚠️ O servidor local continua disponível em ${localFallbackUrl()}.`);
    scheduleRetry();
  } finally {
    starting = false;
  }
}

let fixedUrlCounters: ProbeCounters = { hardFailures: 0, dnsFailures: 0 };

async function probeFixedUrl(): Promise<void> {
  if (shuttingDown || !config.publicUrl) return;

  try {
    const result = await probeUrl(`${config.publicUrl}${TUNNEL_PROBE_PATH}`, TUNNEL_PROBE_TIMEOUT_MS);
    const decision = evaluateProbe(fixedUrlCounters, result, {
      hardFailureLimit: FIXED_URL_FAILURE_LIMIT,
      dnsFailureLimit: FIXED_URL_DNS_FAILURE_LIMIT,
    });
    fixedUrlCounters = decision.counters;

    if (result.ok) {
      if (!fixedUrlReachable) console.log('✅ URL pública voltou a responder normalmente.');
      fixedUrlReachable = true;
    } else if (decision.recycle && fixedUrlReachable) {
      fixedUrlReachable = false;
      console.warn(
        `⚠️ A URL pública ${config.publicUrl} não responde: ${describeProbeFailure(result)}. ` +
        'Verifique o Tailscale Funnel / túnel nomeado.'
      );
    }
  } finally {
    if (!shuttingDown) {
      fixedUrlMonitorTimer = setTimeout(() => void probeFixedUrl(), FIXED_URL_MONITOR_INTERVAL_MS);
    }
  }
}

export function initPublicUrl(): void {
  if (config.publicUrl) {
    activeTunnelUrl = config.publicUrl;
    console.log(`🌐 Usando URL fixa configurada: ${activeTunnelUrl}`);
    // Primeira verificação depois que o servidor e o proxy subirem.
    fixedUrlMonitorTimer = setTimeout(() => void probeFixedUrl(), FIXED_URL_MONITOR_INTERVAL_MS);
    return;
  }

  void startTunnelAttempt();
}

export function getPublicUrl(): string {
  const publicUrl = activeTunnelUrl || config.publicUrl;

  if (!publicUrl) {
    throw new Error('A URL pública ainda não está disponível. Aguarde alguns instantes e tente novamente.');
  }

  return publicUrl;
}

export async function waitForPublicUrl(
  timeoutMs: number = PUBLIC_URL_WAIT_TIMEOUT_MS
): Promise<string> {
  const currentUrl = activeTunnelUrl || config.publicUrl;
  if (currentUrl) return currentUrl;

  return new Promise<string>((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const publicUrl = activeTunnelUrl || config.publicUrl;

      if (publicUrl) {
        clearInterval(timer);
        resolve(publicUrl);
        return;
      }

      if (shuttingDown || Date.now() - startedAt >= timeoutMs) {
        clearInterval(timer);
        reject(
          new Error('O link público está temporariamente indisponível. Aguarde um minuto e tente novamente.')
        );
      }
    }, PUBLIC_URL_POLL_INTERVAL_MS);
  });
}

export function isPublicUrlReady(): boolean {
  if (config.publicUrl) return Boolean(activeTunnelUrl) && fixedUrlReachable;
  return Boolean(activeTunnelUrl);
}

export async function closeTunnel(): Promise<void> {
  shuttingDown = true;
  stopTunnelMonitor();

  if (fixedUrlMonitorTimer) {
    clearTimeout(fixedUrlMonitorTimer);
    fixedUrlMonitorTimer = null;
  }

  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  const currentTunnel = tunnelInstance;
  tunnelInstance = null;
  activeTunnelUrl = '';

  if (currentTunnel) {
    await currentTunnel.close().catch(() => undefined);
  }
}
