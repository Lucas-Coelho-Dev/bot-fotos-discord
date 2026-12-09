import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeField, toDiscordSafeText } from '../src/services/textSanitizer.js';

test('remove quebras de linha e espaços repetidos', () => {
  assert.equal(normalizeField('  Maria\n\n  da   Silva \t'), 'Maria da Silva');
  assert.equal(normalizeField(undefined), '');
});

test('neutraliza menções e formatação do Discord', () => {
  const safe = toDiscordSafeText('@everyone <@123> <@&456> **negrito**');
  assert.ok(!safe.includes('@everyone'), 'não deve conter @everyone literal');
  assert.ok(!safe.includes('<@123>'), 'não deve conter menção de usuário');
  assert.ok(!safe.includes('<@&456>'), 'não deve conter menção de cargo');
  assert.ok(!safe.includes('**negrito**'), 'markdown deve ser escapado');
});
