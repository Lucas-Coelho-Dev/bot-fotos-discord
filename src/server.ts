import fastify, { FastifyError, FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyMultipart from '@fastify/multipart';
import fastifyCors from '@fastify/cors';
import path from 'path';
import { Client, EmbedBuilder, AttachmentBuilder } from 'discord.js';
import { sessionStore } from './services/sessionStore.js';
import { channelStore } from './services/channelStore.js';
import { config } from './config.js';
import { getPublicUrl, isPublicUrlReady } from './services/tunnel.js';
import { generateQrCodeBuffer } from './services/qrCodeService.js';
import { detectImageType } from './services/imageValidation.js';
import { MAX_FIELD_LENGTH, normalizeField, toDiscordSafeText } from './services/textSanitizer.js';
import { RateLimiter } from './services/rateLimiter.js';

export const MAX_PHOTOS_PER_UPLOAD = 3;
const UPLOADS_PER_TOKEN = 10;
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
// Códigos de erro da API do Discord
const DISCORD_UNKNOWN_CHANNEL = 10003;
const DISCORD_MISSING_ACCESS = 50001;
const DISCORD_ENTITY_TOO_LARGE = 40005;

function maxFileSizeMb(): string {
  return (config.maxFileSizeBytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

function fail(statusCode: number, message: string) {
  return { statusCode, body: { success: false, message } };
}

export function createServer(discordClient: Client): FastifyInstance {
  const app = fastify({
    logger: false,
    bodyLimit: 1024 * 1024, // corpos não-multipart (as fotos têm limite próprio abaixo)
  });

  const uploadLimiter = new RateLimiter(UPLOADS_PER_TOKEN, UPLOAD_WINDOW_MS);

  // CORS
  app.register(fastifyCors, {
    origin: '*',
  });

  // Suporte a upload multipart (fotos)
  app.register(fastifyMultipart, {
    limits: {
      fileSize: config.maxFileSizeBytes,
      files: MAX_PHOTOS_PER_UPLOAD,
      fields: 5,
      fieldSize: 1024,
      parts: MAX_PHOTOS_PER_UPLOAD + 5,
    },
  });

  // Servir arquivos estáticos (CSS, JS, imagens) da pasta public
  const publicDir = path.resolve(process.cwd(), 'public');
  app.register(fastifyStatic, {
    root: publicDir,
    prefix: '/',
  });

  // Erros sempre em português e sem detalhes internos.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const limitMessages: Record<string, string> = {
      FST_REQ_FILE_TOO_LARGE: `Cada foto pode ter no máximo ${maxFileSizeMb()} MB. Escolha uma foto menor.`,
      FST_FILES_LIMIT: `Você só pode enviar no máximo ${MAX_PHOTOS_PER_UPLOAD} fotos por vez.`,
      FST_PARTS_LIMIT: 'O envio tem campos ou arquivos demais.',
      FST_FIELDS_LIMIT: 'O envio tem campos demais.',
    };

    if (err.code && limitMessages[err.code]) {
      return reply.status(413).send({ success: false, message: limitMessages[err.code] });
    }

    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) {
      console.error(`Erro interno em ${req.method} ${req.routeOptions?.url ?? 'rota desconhecida'}:`, err);
    }

    return reply.status(status).send({
      success: false,
      message: status === 500
        ? 'Erro interno no servidor. Tente novamente em instantes.'
        : 'Requisição inválida.',
    });
  });

  // Saúde do sistema: Discord conectado e URL pública disponível.
  app.get('/health', async (_req, reply) => {
    const discordReady = discordClient.isReady();
    const tunnelReady = isPublicUrlReady();
    const persistenceOk = sessionStore.healthy && channelStore.healthy;
    const ready = discordReady && tunnelReady;

    return reply.status(ready ? 200 : 503).send({
      status: ready ? 'ok' : 'starting',
      discordReady,
      tunnelReady,
      persistenceOk,
      activeSessions: sessionStore.countActive(),
    });
  });

  // Rota para a página de upload: /upload/:token
  app.get('/upload/:token', async (_req, reply) => {
    return reply.sendFile('index.html');
  });

  // API para verificar se o token é válido
  app.get('/api/session/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const session = sessionStore.getSession(token);
    reply.header('Cache-Control', 'no-store');

    if (!session) {
      return reply.status(404).send({ valid: false, message: 'Sessão expirada ou inexistente.' });
    }

    return reply.send({
      valid: true,
      expiresAt: session.expiresAt,
      maxPhotos: MAX_PHOTOS_PER_UPLOAD,
      maxFileSizeBytes: config.maxFileSizeBytes,
      maxFieldLength: MAX_FIELD_LENGTH,
    });
  });

  // API para obter a imagem do QR Code
  app.get('/api/qrcode/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const session = sessionStore.getSession(token);

    if (!session) {
      return reply.status(404).send('Sessão expirada ou inexistente');
    }

    try {
      const uploadUrl = `${getPublicUrl()}/upload/${token}?source=qr`;
      const qrBuffer = await generateQrCodeBuffer(uploadUrl);
      return reply.type('image/png').header('Cache-Control', 'no-store').send(qrBuffer);
    } catch (err) {
      console.error('Erro ao gerar QR Code para a rota web:', err);
      return reply.status(503).send('QR Code indisponível no momento');
    }
  });

  // API de Upload das Fotos
  app.post('/api/upload/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const session = sessionStore.getSession(token);

    if (!session) {
      return reply.status(400).send({
        success: false,
        code: 'SESSION_EXPIRED',
        message: 'Link de envio expirado ou inválido. Por favor, solicite um novo QR Code ao colaborador.',
      });
    }

    if (!req.isMultipart()) {
      return reply.status(400).send({ success: false, message: 'Envio inválido.' });
    }

    if (!uploadLimiter.tryConsume(token)) {
      return reply.status(429).send({
        success: false,
        message: 'Muitos envios em pouco tempo neste link. Aguarde alguns minutos e tente novamente.',
      });
    }

    const result = await receiveAndDeliver(discordClient, req.parts(), session);
    return reply.status(result.statusCode).send(result.body);
  });

  return app;
}

type UploadSessionInfo = { channelId: string; userId: string };

async function receiveAndDeliver(
  discordClient: Client,
  parts: AsyncIterableIterator<any>,
  session: UploadSessionInfo
) {
  const fields: Record<string, string> = {};
  const photos: Array<{ buffer: Buffer; ext: string }> = [];
  let rejectedFile = false;

  // Processa campos e arquivos. Erros de limite (tamanho/quantidade) são
  // lançados pelo plugin e tratados no setErrorHandler.
  for await (const part of parts) {
    if (part.type === 'file') {
      const buffer: Buffer = await part.toBuffer();
      const detected = detectImageType(buffer);
      if (!detected) {
        rejectedFile = true;
        continue;
      }
      photos.push({ buffer, ext: detected.ext });
    } else if (part.fieldname === 'clientName' || part.fieldname === 'workplace') {
      fields[part.fieldname] = String(part.value ?? '');
    }
  }

  if (rejectedFile) {
    return fail(415, 'Um dos arquivos não é uma foto válida. Envie apenas imagens JPEG, PNG, WebP ou HEIC.');
  }

  const clientName = normalizeField(fields['clientName']);
  const workplace = normalizeField(fields['workplace']);

  if (!clientName || !workplace) {
    return fail(400, 'Por favor, preencha o Nome e o Local onde trabalha.');
  }

  if (clientName.length > MAX_FIELD_LENGTH || workplace.length > MAX_FIELD_LENGTH) {
    return fail(400, `Nome e Local podem ter no máximo ${MAX_FIELD_LENGTH} caracteres.`);
  }

  if (photos.length === 0) {
    return fail(400, 'Nenhuma foto foi selecionada.');
  }

  const channel = await discordClient.channels.fetch(session.channelId).catch(() => null);

  if (!channel || !channel.isTextBased() || !('send' in channel)) {
    return fail(410, 'O canal de atendimento não está mais disponível. Peça um novo QR Code ao colaborador.');
  }

  const stamp = Date.now();
  const attachments = photos.map(
    (photo, idx) => new AttachmentBuilder(photo.buffer, { name: `foto_${stamp}_${idx + 1}${photo.ext}` })
  );

  const nowFormatted = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date());

  const safeName = toDiscordSafeText(clientName);
  const safeWorkplace = toDiscordSafeText(workplace);

  const embed = new EmbedBuilder()
    .setColor(0x23A55A)
    .setTitle('📸 Novo Lote de Fotos Recebido!')
    .setDescription('Fotos enviadas diretamente pelo celular através do QR Code.')
    .addFields(
      { name: '👤 Remetente / Cliente', value: safeName, inline: true },
      { name: '🏢 Unidade / Loja', value: safeWorkplace, inline: true },
      { name: '🕒 Horário de Envio', value: nowFormatted, inline: true },
      { name: '🖼️ Total de Fotos', value: `${photos.length} foto(s)`, inline: true }
    )
    .setFooter({ text: 'Sessão ativa por 24h • Mais fotos podem ser enviadas no mesmo QR Code' })
    .setTimestamp();

  try {
    await channel.send({
      content: `🔔 <@${session.userId}> Novas fotos recebidas de **${safeName}** (${safeWorkplace})!`,
      embeds: [embed],
      files: attachments,
      // Só o colaborador dono da sessão pode ser notificado.
      allowedMentions: { users: [session.userId], roles: [], parse: [] },
    });
  } catch (err: any) {
    console.error(`Erro ao entregar ${photos.length} foto(s) no canal ${session.channelId}:`, err?.code ?? '', err?.message ?? err);

    if (err?.code === DISCORD_ENTITY_TOO_LARGE || err?.status === 413) {
      return fail(413, `As fotos ficaram grandes demais para o Discord. Envie no máximo ${maxFileSizeMb()} MB por foto, ou menos fotos por vez.`);
    }
    if (err?.code === DISCORD_UNKNOWN_CHANNEL || err?.code === DISCORD_MISSING_ACCESS) {
      return fail(410, 'O canal de atendimento não está mais disponível. Peça um novo QR Code ao colaborador.');
    }
    return fail(502, 'Falha ao entregar fotos no Discord. Tente novamente em instantes.');
  }

  console.log(`[Upload] ${photos.length} foto(s) entregue(s) no canal ${session.channelId}`);

  return {
    statusCode: 200,
    body: { success: true, message: 'Fotos entregues no Discord com sucesso!', count: photos.length },
  };
}
