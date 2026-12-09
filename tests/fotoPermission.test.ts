import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFotoPermission, FotoPermissionInput } from '../src/commands/foto.js';
import { channelStore } from '../src/services/channelStore.js';

channelStore.setChannelForUser('dono', 'canal-do-dono');

const base: FotoPermissionInput = {
  guildId: 'guild-1',
  channelId: 'canal-do-dono',
  userId: 'dono',
  roleIds: [],
  isAdministrator: false,
};

test('dono pode usar /foto no próprio canal particular', () => {
  assert.deepEqual(checkFotoPermission(base), { allowed: true });
});

test('/foto é recusado em canal público ou não registrado', () => {
  const result = checkFotoPermission({ ...base, channelId: 'canal-geral' });
  assert.equal(result.allowed, false);
  assert.match((result as { message: string }).message, /só funciona dentro do seu canal particular/);
});

test('outro colaborador não pode usar o canal de alguém', () => {
  const result = checkFotoPermission({ ...base, userId: 'outro' });
  assert.equal(result.allowed, false);
  assert.match((result as { message: string }).message, /pertence a outro colaborador/);
});

test('cargo admin e administradores podem atender no canal de um colaborador', () => {
  assert.equal(checkFotoPermission({ ...base, userId: 'gerente', roleIds: ['role-admin'] }).allowed, true);
  assert.equal(checkFotoPermission({ ...base, userId: 'adm', isAdministrator: true }).allowed, true);
});

test('admin também não gera link fora de canal particular', () => {
  const result = checkFotoPermission({ ...base, channelId: 'canal-geral', isAdministrator: true });
  assert.equal(result.allowed, false);
});

test('/foto é recusado fora do servidor configurado e em mensagens diretas', () => {
  assert.equal(checkFotoPermission({ ...base, guildId: 'outro-servidor' }).allowed, false);
  assert.equal(checkFotoPermission({ ...base, guildId: null }).allowed, false);
});
