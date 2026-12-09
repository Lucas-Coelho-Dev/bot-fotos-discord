import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';
import { sessionStore } from '../src/services/sessionStore.js';
import { initPublicUrl, closeTunnel } from '../src/services/tunnel.js';
import { fakeDiscord, multipart, JPEG, PNG, FilePart } from './helpers.js';

initPublicUrl();
test.after(async () => {
  await closeTunnel();
});

const NAME_FIELDS = { clientName: 'Maria', workplace: 'Loja Centro' };
const photo = (data = JPEG, name = 'foto.jpg', type = 'image/jpeg'): FilePart => ({ name, type, data });

async function upload(
  fields: Record<string, string>,
  files: FilePart[],
  discord = fakeDiscord(),
  token = sessionStore.createSession('channel-1', 'user-42', 'guild-1').token
) {
  const app = createServer(discord.client);
  await app.ready();
  const body = await multipart(fields, files);
  const res = await app.inject({ method: 'POST', url: `/api/upload/${token}`, ...body });
  await app.close();
  return { res, json: JSON.parse(res.payload), sent: discord.sent };
}

test('upload válido entrega as fotos no canal da sessão', async () => {
  const { res, json, sent } = await upload(NAME_FIELDS, [photo(), photo(PNG, 'b.png', 'image/png')]);
  assert.equal(res.statusCode, 200, res.payload);
  assert.equal(json.success, true);
  assert.equal(json.count, 2);
  assert.equal(sent.length, 1);
  assert.match(sent[0].files![0].name!, /\.jpg$/);
  assert.match(sent[0].files![1].name!, /\.png$/);
  assert.deepEqual(sent[0].allowedMentions.users, ['user-42']);
  assert.deepEqual(sent[0].allowedMentions.parse, []);
});

test('extensão vem do conteúdo real, não do nome enviado', async () => {
  const { res, sent } = await upload(NAME_FIELDS, [photo(JPEG, 'virus.exe', 'image/jpeg')]);
  assert.equal(res.statusCode, 200);
  assert.match(sent[0].files![0].name!, /\.jpg$/);
});

test('arquivo que não é imagem é recusado', async () => {
  const { res, json, sent } = await upload(NAME_FIELDS, [
    photo(Buffer.from('MZ executável disfarçado'.padEnd(64, 'x')), 'foto.jpg', 'image/jpeg'),
  ]);
  assert.equal(res.statusCode, 415);
  assert.match(json.message, /não é uma foto válida/);
  assert.equal(sent.length, 0);
});

test('foto acima do tamanho máximo é recusada com mensagem clara', async () => {
  const big = Buffer.concat([JPEG, Buffer.alloc(1024 * 1024 + 10)]); // limite de teste: 1 MB
  const { res, json, sent } = await upload(NAME_FIELDS, [photo(big)]);
  assert.equal(res.statusCode, 413);
  assert.match(json.message, /no máximo 1 MB/);
  assert.equal(sent.length, 0);
});

test('mais de 3 fotos é recusado', async () => {
  const { res, json, sent } = await upload(NAME_FIELDS, [photo(), photo(), photo(), photo()]);
  assert.equal(res.statusCode, 413);
  assert.match(json.message, /no máximo 3 fotos/);
  assert.equal(sent.length, 0);
});

test('campos obrigatórios', async () => {
  const semNome = await upload({ workplace: 'Loja' }, [photo()]);
  assert.equal(semNome.res.statusCode, 400);
  const soEspacos = await upload({ clientName: '   ', workplace: 'Loja' }, [photo()]);
  assert.equal(soEspacos.res.statusCode, 400);
  const semFotos = await upload(NAME_FIELDS, []);
  assert.equal(semFotos.res.statusCode, 400);
  assert.match(semFotos.json.message, /Nenhuma foto/);
});

test('nome muito longo é recusado', async () => {
  const { res, json } = await upload({ clientName: 'x'.repeat(81), workplace: 'Loja' }, [photo()]);
  assert.equal(res.statusCode, 400);
  assert.match(json.message, /80 caracteres/);
});

test('menções digitadas pelo cliente não viram notificações', async () => {
  const { res, sent } = await upload({ clientName: '@everyone <@&999>', workplace: '**Loja**' }, [photo()]);
  assert.equal(res.statusCode, 200);
  assert.ok(!sent[0].content!.includes('@everyone'));
  assert.ok(!sent[0].content!.includes('<@&999>'));
  assert.deepEqual(sent[0].allowedMentions.roles, []);
});

test('sessão inexistente ou expirada', async () => {
  const inexistente = await upload(NAME_FIELDS, [photo()], fakeDiscord(), 'f'.repeat(32));
  assert.equal(inexistente.res.statusCode, 400);
  assert.equal(inexistente.json.code, 'SESSION_EXPIRED');

  const session = sessionStore.createSession('channel-1', 'user-42', 'guild-1');
  session.expiresAt = Date.now() - 1;
  const expirada = await upload(NAME_FIELDS, [photo()], fakeDiscord(), session.token);
  assert.equal(expirada.res.statusCode, 400);
  assert.equal(expirada.json.code, 'SESSION_EXPIRED');
});

test('canal apagado no Discord', async () => {
  const { res, json } = await upload(NAME_FIELDS, [photo()], fakeDiscord({ channelExists: false }));
  assert.equal(res.statusCode, 410);
  assert.match(json.message, /canal de atendimento não está mais disponível/);
});

test('falha do Discord ao entregar', async () => {
  const generic = await upload(NAME_FIELDS, [photo()], fakeDiscord({ sendError: new Error('ECONNRESET') }));
  assert.equal(generic.res.statusCode, 502);
  assert.match(generic.json.message, /Falha ao entregar/);

  const tooLarge = await upload(NAME_FIELDS, [photo()], fakeDiscord({ sendError: Object.assign(new Error('Request entity too large'), { code: 40005 }) }));
  assert.equal(tooLarge.res.statusCode, 413);
});

test('limite de envios por link', async () => {
  const discord = fakeDiscord();
  const app = createServer(discord.client);
  await app.ready();
  const { token } = sessionStore.createSession('channel-1', 'user-42', 'guild-1');

  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const body = await multipart(NAME_FIELDS, [photo()]);
    const res = await app.inject({ method: 'POST', url: `/api/upload/${token}`, ...body });
    statuses.push(res.statusCode);
  }
  await app.close();

  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(200));
  assert.equal(statuses[10], 429);
});

test('API de sessão informa os limites para a página', async () => {
  const app = createServer(fakeDiscord().client);
  await app.ready();
  const { token } = sessionStore.createSession('channel-1', 'user-42', 'guild-1');
  const res = await app.inject({ method: 'GET', url: `/api/session/${token}` });
  const json = JSON.parse(res.payload);
  assert.equal(res.statusCode, 200);
  assert.equal(json.maxPhotos, 3);
  assert.equal(json.maxFileSizeBytes, 1024 * 1024);

  const missing = await app.inject({ method: 'GET', url: '/api/session/token-fantasma-123' });
  assert.equal(missing.statusCode, 404);
  await app.close();
});

test('/health reflete o estado do Discord', async () => {
  const offline = createServer(fakeDiscord({ ready: false }).client);
  await offline.ready();
  const resOffline = await offline.inject({ method: 'GET', url: '/health' });
  assert.equal(resOffline.statusCode, 503);
  assert.equal(JSON.parse(resOffline.payload).discordReady, false);
  await offline.close();

  const online = createServer(fakeDiscord({ ready: true }).client);
  await online.ready();
  const resOnline = await online.inject({ method: 'GET', url: '/health' });
  assert.equal(resOnline.statusCode, 200);
  assert.equal(JSON.parse(resOnline.payload).persistenceOk, true);
  await online.close();
});
