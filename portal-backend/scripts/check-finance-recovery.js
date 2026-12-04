import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createPortalApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const config = loadConfig('local');
for (const url of [config.academicApiUrl, config.financeApiUrl]) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname), 'Expected local demo APIs');
}
const dbDirectory = new URL('../../student-portal-db/', import.meta.url);
function compose(...args) {
  return execFileSync('docker', ['compose', ...args], { cwd: dbDirectory, encoding: 'utf8' }).trim();
}
function get(url) {
  return fetch(url, { signal: AbortSignal.timeout(config.academicTimeoutMs + config.financeTimeoutMs + 2000) });
}

assert.equal(compose('ps', '--status', 'running', '--services', 'finance-db'), 'finance-db');
let financeLookups = 0;
const circuitCooldownMs = 2000;
const server = createPortalApp({
  ...config,
  circuitFailureThreshold: 2,
  circuitCooldownMs,
  fetchImpl(url, options) {
    if (url === config.financeApiUrl + '/api/students/SV001/tuition') financeLookups++;
    return fetch(url, options);
  },
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const overviewUrl = 'http://127.0.0.1:' + server.address().port + '/api/student-overview/SV001';
try {
  const before = await (await get(overviewUrl)).json();
  assert.equal(before.status, 'complete');
  assert.equal(before.finance.total_remaining, 5000000);
  try {
    compose('stop', 'finance-db');
    assert.equal((await get(config.financeApiUrl + '/health')).status, 200);
    assert.equal((await get(config.financeApiUrl + '/ready')).status, 503);
    assert.equal((await get(config.financeApiUrl + '/api/students/SV001/tuition')).status, 503);
    const response = await get(overviewUrl);
    assert.equal(response.status, 200);
    const partial = await response.json();
    assert.equal(partial.status, 'partial');
    assert.deepEqual(partial.student, before.student);
    assert.equal(partial.finance, null);
    assert.equal(partial.errors[0].source, 'finance');
    assert.equal((await (await get(overviewUrl)).json()).status, 'partial');
    assert.equal(financeLookups, 3); // one healthy call followed by two failures
    assert.equal((await (await get(overviewUrl)).json()).status, 'partial');
    assert.equal(financeLookups, 3, 'open circuit must skip Finance HTTP calls');
    console.log('PASS TC09: Finance DB offline, student profile available');
  } finally {
    compose('start', 'finance-db');
  }

  const deadline = Date.now() + 30000;
  while ((await get(config.financeApiUrl + '/ready')).status !== 200) {
    assert.ok(Date.now() < deadline, 'Finance was not ready within 30 seconds');
    await delay(250);
  }
  await delay(circuitCooldownMs);
  const restored = await (await get(overviewUrl)).json();
  assert.equal(restored.status, 'complete');
  assert.equal(financeLookups, 4, 'a recovery probe must reach Finance');
  assert.deepEqual(restored.finance, before.finance);
  console.log('PASS TC10: Finance and Portal recovered');
} finally {
  server.close();
  server.closeAllConnections();
}
