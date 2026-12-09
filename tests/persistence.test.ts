import { TEST_DATA_DIR } from './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { SessionStore } from '../src/services/sessionStore.js';
import { ChannelStore } from '../src/services/channelStore.js';
import { readJsonFile, writeJsonFileAtomic } from '../src/services/jsonFile.js';

function freshDir(name: string): string {
  const dir = path.join(TEST_DATA_DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('sessões sobrevivem a uma reinicialização', () => {
  const dir = freshDir('restart');
  const first = new SessionStore(dir);
  const session = first.createSession('canal-1', 'user-1', 'guild-1');

  const afterRestart = new SessionStore(dir);
  const loaded = afterRestart.getSession(session.token);
  assert.ok(loaded, 'a sessão deveria continuar válida após recarregar o arquivo');
  assert.equal(loaded.channelId, 'canal-1');
});

test('sessão expirada é rejeitada e removida', () => {
  const dir = freshDir('expired');
  const store = new SessionStore(dir);
  const session = store.createSession('canal-1', 'user-1', 'guild-1');
  store.getSession(session.token)!.expiresAt = Date.now() - 1;

  assert.equal(store.getSession(session.token), null);
  assert.equal(new SessionStore(dir).getSession(session.token), null, 'não deve voltar após reinício');
});

test('sessões expiradas não são carregadas do disco', () => {
  const dir = freshDir('expired-on-disk');
  const token = 'a'.repeat(32);
  fs.writeFileSync(
    path.join(dir, 'sessions.json'),
    JSON.stringify([{ token, channelId: 'c', userId: 'u', guildId: 'g', createdAt: 0, expiresAt: Date.now() - 1000 }])
  );
  assert.equal(new SessionStore(dir).getSession(token), null);
});

test('tokens com formato inválido nunca são aceitos', () => {
  const store = new SessionStore(freshDir('format'));
  assert.equal(store.getSession('../../etc/passwd'), null);
  assert.equal(store.getSession('token-fantasma-123'), null);
});

test('gravação atômica mantém backup da versão anterior', () => {
  const file = path.join(freshDir('atomic'), 'dados.json');
  writeJsonFileAtomic(file, { versao: 1 });
  writeJsonFileAtomic(file, { versao: 2 });

  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf-8')), { versao: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf-8')), { versao: 1 });
  assert.deepEqual(
    fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.tmp')),
    [],
    'não deve sobrar arquivo temporário'
  );
});

test('channels.json corrompido é preservado e restaurado do backup', () => {
  const dir = freshDir('corrupt');
  const store = new ChannelStore(dir);
  store.setChannelForUser('user-1', 'canal-1');
  store.setChannelForUser('user-2', 'canal-2'); // .bak agora contém user-1

  fs.writeFileSync(path.join(dir, 'channels.json'), '{"user-1": "canal-1", "user-2": "can'); // queda no meio

  const recovered = new ChannelStore(dir);
  assert.equal(recovered.getChannelForUser('user-1'), 'canal-1');
  assert.ok(
    fs.readdirSync(dir).some((f) => f.startsWith('channels.json.corrupt-')),
    'o arquivo danificado deve ser guardado para análise'
  );
});

test('arquivo corrompido sem backup não é apagado', () => {
  const dir = freshDir('corrupt-no-backup');
  fs.writeFileSync(path.join(dir, 'channels.json'), '{ isto não é json');

  const store = new ChannelStore(dir);
  assert.equal(store.healthy, false);
  const copies = fs.readdirSync(dir).filter((f) => f.startsWith('channels.json.corrupt-'));
  assert.equal(copies.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, copies[0]), 'utf-8'), '{ isto não é json');

  const result = readJsonFile(path.join(dir, 'inexistente.json'));
  assert.equal(result.status, 'missing');
});
