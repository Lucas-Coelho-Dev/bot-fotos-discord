import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import type { LookupFunction } from 'node:net';

/**
 * Verificação de que a URL pública responde, sem depender só do DNS do
 * computador.
 *
 * Endereços novos do trycloudflare.com levam alguns minutos para aparecer em
 * alguns provedores/roteadores, e o Windows guarda em cache a resposta
 * "não existe". Por isso a sonda resolve o nome primeiro pelos DNS públicos
 * (Cloudflare e Google) e só depois pelo DNS do sistema, e um erro de DNS é
 * classificado à parte: ele não prova que o túnel caiu.
 */

export type ProbeResult =
  | { ok: true; status: number }
  | { ok: false; kind: 'dns' | 'http' | 'network'; detail: string };

const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ENODATA', 'ESERVFAIL', 'ETIMEOUT']);

const publicResolver = new dns.promises.Resolver({ timeout: 3_000, tries: 2 });
publicResolver.setServers(['1.1.1.1', '1.0.0.1', '8.8.8.8']);

/** lookup compatível com http(s).request: DNS público primeiro, depois o do sistema. */
export const publicDnsLookup: LookupFunction = (hostname, options, callback) => {
  publicResolver
    .resolve4(hostname)
    .then((addresses) => {
      if (!addresses.length) throw new Error('sem endereços');
      if ((options as dns.LookupOptions).all) {
        (callback as any)(null, addresses.map((address) => ({ address, family: 4 })));
      } else {
        callback(null, addresses[0], 4);
      }
    })
    .catch(() => dns.lookup(hostname, options as dns.LookupOptions, callback as any));
};

export function isDnsError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return typeof code === 'string' && DNS_ERROR_CODES.has(code);
}

export function probeUrl(
  url: string,
  timeoutMs: number,
  lookup: LookupFunction = publicDnsLookup
): Promise<ProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: ProbeResult) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    let target: URL;
    try {
      target = new URL(url);
    } catch {
      finish({ ok: false, kind: 'network', detail: 'URL inválida' });
      return;
    }

    const client = target.protocol === 'http:' ? http : https;
    const req = client.get(target, { lookup, timeout: timeoutMs }, (res) => {
      res.resume();
      const status = res.statusCode ?? 0;
      if (status >= 200 && status < 400) finish({ ok: true, status });
      else finish({ ok: false, kind: 'http', detail: `HTTP ${status}` });
    });

    req.on('timeout', () => req.destroy(Object.assign(new Error('tempo limite'), { code: 'ETIMEDOUT_PROBE' })));
    req.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        kind: isDnsError(err) ? 'dns' : 'network',
        detail: err.code ? `${err.code}` : err.message,
      });
    });
  });
}

export interface ProbeCounters {
  /** Falhas seguidas que indicam túnel quebrado (HTTP de erro, conexão recusada, tempo limite). */
  hardFailures: number;
  /** Falhas seguidas só de DNS (nome ainda não propagou ou cache negativo). */
  dnsFailures: number;
}

export interface ProbeLimits {
  hardFailureLimit: number;
  dnsFailureLimit: number;
}

/**
 * Decide se o túnel deve ser recriado. Falhas só de DNS têm um limite muito
 * maior, porque recriar o túnel gera outro nome novo, que também ainda não
 * propagou: era isso que causava o laço de recriações.
 */
export function evaluateProbe(
  counters: ProbeCounters,
  result: ProbeResult,
  limits: ProbeLimits
): { counters: ProbeCounters; recycle: boolean } {
  if (result.ok) return { counters: { hardFailures: 0, dnsFailures: 0 }, recycle: false };

  if (result.kind === 'dns') {
    const next = { hardFailures: counters.hardFailures, dnsFailures: counters.dnsFailures + 1 };
    return { counters: next, recycle: next.dnsFailures >= limits.dnsFailureLimit };
  }

  const next = { hardFailures: counters.hardFailures + 1, dnsFailures: 0 };
  return { counters: next, recycle: next.hardFailures >= limits.hardFailureLimit };
}
