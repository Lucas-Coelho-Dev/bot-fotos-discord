import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';
import { evaluateProbe, probeUrl, isDnsError } from '../src/services/urlProbe.js';

const limits = { hardFailureLimit: 2, dnsFailureLimit: 20 };
const zero = { hardFailures: 0, dnsFailures: 0 };

test('falha só de DNS não recria o túnel logo de cara', () => {
  let counters = zero;
  for (let i = 1; i < 20; i++) {
    const decision = evaluateProbe(counters, { ok: false, kind: 'dns', detail: 'ENOTFOUND' }, limits);
    assert.equal(decision.recycle, false, `não deveria recriar na falha de DNS ${i}`);
    counters = decision.counters;
  }
  // Depois de ~10 minutos sem resolver, aí sim recria.
  assert.equal(evaluateProbe(counters, { ok: false, kind: 'dns', detail: 'ENOTFOUND' }, limits).recycle, true);
});

test('falhas reais seguidas recriam o túnel', () => {
  const first = evaluateProbe(zero, { ok: false, kind: 'http', detail: 'HTTP 530' }, limits);
  assert.equal(first.recycle, false);
  const second = evaluateProbe(first.counters, { ok: false, kind: 'network', detail: 'ECONNRESET' }, limits);
  assert.equal(second.recycle, true);
});

test('resposta boa zera os contadores', () => {
  const decision = evaluateProbe({ hardFailures: 1, dnsFailures: 7 }, { ok: true, status: 200 }, limits);
  assert.deepEqual(decision.counters, zero);
  assert.equal(decision.recycle, false);
});

test('sonda classifica DNS, HTTP e sucesso', async () => {
  const server = http.createServer((req, res) => {
    res.statusCode = req.url === '/quebrado' ? 530 : 200;
    res.end('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;

  const toLocalhost: LookupFunction = (_host, options, cb) => {
    if ((options as any).all) (cb as any)(null, [{ address: '127.0.0.1', family: 4 }]);
    else cb(null, '127.0.0.1', 4);
  };
  const notFound: LookupFunction = (host, _options, cb) => {
    cb(Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' }), '', 4);
  };

  const ok = await probeUrl(`http://tunel-novo.trycloudflare.test:${port}/`, 2000, toLocalhost);
  assert.deepEqual(ok, { ok: true, status: 200 });

  const broken = await probeUrl(`http://tunel-novo.trycloudflare.test:${port}/quebrado`, 2000, toLocalhost);
  assert.equal(broken.ok, false);
  assert.equal((broken as any).kind, 'http');

  const dns = await probeUrl(`http://ainda-nao-propagou.trycloudflare.test:${port}/`, 2000, notFound);
  assert.equal(dns.ok, false);
  assert.equal((dns as any).kind, 'dns');

  server.close();
  assert.equal(isDnsError({ code: 'EAI_AGAIN' }), true);
  assert.equal(isDnsError({ code: 'ECONNREFUSED' }), false);
});
