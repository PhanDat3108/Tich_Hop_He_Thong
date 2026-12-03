import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { loadConfig } from '../src/config.js';
import { createPortalApp } from '../src/app.js';

async function startTestPortal(t, overrides = {}) {
  const config = {
    ...loadConfig('local', new URL('../', import.meta.url)),
    ...overrides,
  };
  const server = createPortalApp({ ...config, logger: () => {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('real Academic & Finance APIs: readiness and full student overview scenarios (TC07)', async (t) => {
  const portal = await startTestPortal(t);

  const ready = await fetch(`${portal}/ready`);
  assert.equal(ready.status, 200);
  assert.deepEqual((await ready.json()).dependencies, {
    academic: 'ready',
    finance: 'ready',
  });

  // SV001: partial payment, total_remaining = 5,000,000
  const sv001Res = await fetch(`${portal}/api/student-overview/SV001`, {
    headers: { 'X-Request-ID': 'integration-sv001' },
  });
  assert.equal(sv001Res.status, 200);
  assert.equal(sv001Res.headers.get('X-Request-ID'), 'integration-sv001');
  const sv001 = await sv001Res.json();
  assert.equal(sv001.request_id, 'integration-sv001');
  assert.equal(sv001.status, 'complete');
  assert.equal(sv001.student.full_name, 'Nguyễn Văn An');
  assert.equal(sv001.finance.total_remaining, 5000000);
  assert.deepEqual(sv001.errors, []);

  // SV002: paid in full (has items, total_remaining = 0)
  const sv002 = await (await fetch(`${portal}/api/student-overview/SV002`)).json();
  assert.equal(sv002.status, 'complete');
  assert.ok(sv002.finance.items.length > 0);
  assert.equal(sv002.finance.total_remaining, 0);

  // SV004: two semesters, total_remaining = 13,000,000
  const sv004 = await (await fetch(`${portal}/api/student-overview/SV004`)).json();
  assert.equal(sv004.status, 'complete');
  assert.equal(sv004.finance.total_remaining, 13000000);

  // SV005 & SV500: valid student, no tuition fees (items = [], total_remaining = 0)
  for (const id of ['SV005', 'SV500']) {
    const body = await (await fetch(`${portal}/api/student-overview/${id}`)).json();
    assert.equal(body.status, 'complete');
    assert.equal(body.student.student_id, id);
    assert.deepEqual(body.finance.items, []);
    assert.equal(body.finance.total_remaining, 0);
    assert.deepEqual(body.errors, []);
  }

  // SV999: Academic 404 -> Portal 404 STUDENT_NOT_FOUND
  const sv999Res = await fetch(`${portal}/api/student-overview/SV999`);
  assert.equal(sv999Res.status, 404);
  assert.equal((await sv999Res.json()).error.code, 'STUDENT_NOT_FOUND');

  // Invalid format -> Portal 400 INVALID_STUDENT_ID
  const invalidRes = await fetch(`${portal}/api/student-overview/abc!`);
  assert.equal(invalidRes.status, 400);
  assert.equal((await invalidRes.json()).error.code, 'INVALID_STUDENT_ID');
});

test('real Academic + unreachable Finance produces partial result without fabricating 0 debt (TC08)', async (t) => {
  const portal = await startTestPortal(t, {
    financeApiUrl: 'http://127.0.0.1:1',
    financeTimeoutMs: 500,
  });

  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'partial');
  assert.equal(body.student.student_id, 'SV001');
  assert.equal(body.student.full_name, 'Nguyễn Văn An');
  assert.equal(body.finance, null);
  assert.equal(body.errors.length, 1);
  assert.equal(body.errors[0].source, 'finance');
  assert.equal(body.errors[0].code, 'UPSTREAM_UNAVAILABLE');
});
