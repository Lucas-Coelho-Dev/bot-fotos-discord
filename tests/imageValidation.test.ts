import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectImageType } from '../src/services/imageValidation.js';
import { JPEG, PNG, WEBP, HEIC } from './helpers.js';

test('detecta JPEG, PNG, WebP e HEIC pela assinatura', () => {
  assert.equal(detectImageType(JPEG)?.ext, '.jpg');
  assert.equal(detectImageType(PNG)?.ext, '.png');
  assert.equal(detectImageType(WEBP)?.ext, '.webp');
  assert.equal(detectImageType(HEIC)?.ext, '.heic');
});

test('rejeita arquivos que não são imagens, mesmo com nome de foto', () => {
  assert.equal(detectImageType(Buffer.from('MZ' + 'x'.repeat(100))), null); // executável Windows
  assert.equal(detectImageType(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(detectImageType(Buffer.from('%PDF-1.7 ' + 'x'.repeat(50))), null);
  assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageType(Buffer.alloc(0)), null);
});
