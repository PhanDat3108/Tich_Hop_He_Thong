import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPortalApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createCircuitBreaker } from '../src/circuit-breaker.js';

const SAMPLE_STUDENT = {
  student_id: 'SV001',
  full_name: 'Nguyễn Văn An',
  class_name: 'D24CNTT01',
  major: 'Công nghệ thông tin',
  status: 'active',
};

const SAMPLE_FINANCE = {
  student_id: 'SV001',
  currency: 'VND',
  items: [
    {
      tuition_id: 'HP001',
      semester: '2026-1',
      fee_code: 'TUITION',
      description: 'Học phí học kỳ 1',
      amount_due: 8000000,
      amount_paid: 3000000,
      remaining: 5000000,
      currency: 'VND',
      due_date: '2026-12-15',
      payment_status: 'partial',
      is_overdue: false,
    },
  ],
  total_remaining: 5000000,
};

async function startMockServer(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      })
  );
  return `http://127.0.0.1:${server.address().port}`;
}

async function startPortal(t, options) {
  const app = createPortalApp({
    logger: () => {},
    ...options,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

test('invalid student ID is rejected with 400 without calling Academic or Finance', async (t) => {
  let academicCalls = 0;
  let financeCalls = 0;
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    academicCalls++;
    sendJson(res, 200, SAMPLE_STUDENT);
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, SAMPLE_FINANCE);
  });
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });

  for (const invalid of ['abc!', 'SV12', 'SV0001', '12345']) {
    const res = await fetch(`${portal}/api/student-overview/${encodeURIComponent(invalid)}`);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'INVALID_STUDENT_ID');
    assert.ok(body.request_id);
  }
  assert.equal(academicCalls, 0);
  assert.equal(financeCalls, 0);
});

test('normalizes student ID, executes sequentially, and propagates X-Request-ID to both sources', async (t) => {
  const trace = [];
  const seenRequestIds = [];

  const academicApiUrl = await startMockServer(t, (req, res) => {
    trace.push('academic');
    seenRequestIds.push(req.headers['x-request-id']);
    assert.equal(req.url, '/api/students/SV001');
    assert.equal(req.headers.accept, 'application/json');
    sendJson(res, 200, SAMPLE_STUDENT);
  });

  const financeApiUrl = await startMockServer(t, (req, res) => {
    trace.push('finance');
    seenRequestIds.push(req.headers['x-request-id']);
    assert.equal(req.url, '/api/students/SV001/tuition');
    assert.equal(req.headers.accept, 'application/json');
    sendJson(res, 200, SAMPLE_FINANCE);
  });

  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const res = await fetch(`${portal}/api/student-overview/%20sv001%20`, {
    headers: { 'X-Request-ID': 'req-portal-123' },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Request-ID'), 'req-portal-123');
  assert.deepEqual(trace, ['academic', 'finance']);
  assert.deepEqual(seenRequestIds, ['req-portal-123', 'req-portal-123']);

  const body = await res.json();
  assert.deepEqual(body, {
    request_id: 'req-portal-123',
    status: 'complete',
    student: SAMPLE_STUDENT,
    finance: SAMPLE_FINANCE,
    errors: [],
  });
});

test('replaces invalid incoming X-Request-ID with generated UUID and propagates same ID', async (t) => {
  const seen = [];
  const academicApiUrl = await startMockServer(t, (req, res) => {
    seen.push(req.headers['x-request-id']);
    sendJson(res, 200, SAMPLE_STUDENT);
  });
  const financeApiUrl = await startMockServer(t, (req, res) => {
    seen.push(req.headers['x-request-id']);
    sendJson(res, 200, SAMPLE_FINANCE);
  });

  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const res = await fetch(`${portal}/api/student-overview/SV001`, {
    headers: { 'X-Request-ID': 'bad id with spaces!' },
  });
  const reqId = res.headers.get('X-Request-ID');
  assert.ok(reqId && reqId !== 'bad id with spaces!');
  assert.deepEqual(seen, [reqId, reqId]);
});

test('distinguishes empty tuition list (complete) from finance failure', async (t) => {
  const sv005 = { ...SAMPLE_STUDENT, student_id: 'SV005' };
  const emptyFinance = { student_id: 'SV005', currency: 'VND', items: [], total_remaining: 0 };

  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, sv005));
  const financeApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, emptyFinance));
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });

  const res = await fetch(`${portal}/api/student-overview/SV005`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'complete');
  assert.deepEqual(body.finance, emptyFinance);
  assert.deepEqual(body.errors, []);
});

test('Academic 404 returns 404 STUDENT_NOT_FOUND and stops before calling Finance', async (t) => {
  let financeCalls = 0;
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    sendJson(res, 404, {
      request_id: 'x',
      error: { code: 'STUDENT_NOT_FOUND', message: 'Không tìm thấy sinh viên' },
    });
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, { student_id: 'SV999', currency: 'VND', items: [], total_remaining: 0 });
  });

  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const res = await fetch(`${portal}/api/student-overview/SV999`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'STUDENT_NOT_FOUND');
  assert.equal(financeCalls, 0);
});

test('Academic 503 DATABASE_UNAVAILABLE returns 503 UPSTREAM_UNAVAILABLE and does not call Finance', async (t) => {
  let financeCalls = 0;
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    sendJson(res, 503, {
      request_id: 'x',
      error: { code: 'DATABASE_UNAVAILABLE', message: 'DB down' },
    });
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, SAMPLE_FINANCE);
  });

  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error.source, 'academic');
  assert.equal(body.error.code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(financeCalls, 0);
});

test('Academic timeout returns 504 UPSTREAM_TIMEOUT and does not call Finance', async (t) => {
  let financeCalls = 0;
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    setTimeout(() => sendJson(res, 200, SAMPLE_STUDENT), 500);
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, SAMPLE_FINANCE);
  });

  const portal = await startPortal(t, {
    academicApiUrl,
    financeApiUrl,
    academicTimeoutMs: 100,
  });
  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 504);
  const body = await res.json();
  assert.equal(body.error.source, 'academic');
  assert.equal(body.error.code, 'UPSTREAM_TIMEOUT');
  assert.equal(financeCalls, 0);
});

test('Academic malformed JSON returns 502 UPSTREAM_INVALID_RESPONSE', async (t) => {
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html>not json</html>');
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, SAMPLE_FINANCE));
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });

  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.error.source, 'academic');
  assert.equal(body.error.code, 'UPSTREAM_INVALID_RESPONSE');
});

test('Finance unreachable returns 200 partial with student profile, finance: null, and error (never 0 debt)', async (t) => {
  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, SAMPLE_STUDENT));
  const portal = await startPortal(t, {
    academicApiUrl,
    financeApiUrl: 'http://127.0.0.1:1',
    financeTimeoutMs: 500,
  });

  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'partial');
  assert.deepEqual(body.student, SAMPLE_STUDENT);
  assert.equal(body.finance, null);
  assert.equal(body.errors.length, 1);
  assert.equal(body.errors[0].source, 'finance');
  assert.equal(body.errors[0].code, 'UPSTREAM_UNAVAILABLE');
});

test('Finance timeout returns 200 partial with UPSTREAM_TIMEOUT', async (t) => {
  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, SAMPLE_STUDENT));
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    setTimeout(() => sendJson(res, 200, SAMPLE_FINANCE), 500);
  });

  const portal = await startPortal(t, {
    academicApiUrl,
    financeApiUrl,
    financeTimeoutMs: 100,
  });
  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'partial');
  assert.deepEqual(body.student, SAMPLE_STUDENT);
  assert.equal(body.finance, null);
  assert.equal(body.errors[0].source, 'finance');
  assert.equal(body.errors[0].code, 'UPSTREAM_TIMEOUT');
});

test('Finance invalid payload returns 200 partial with UPSTREAM_INVALID_RESPONSE', async (t) => {
  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, SAMPLE_STUDENT));
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    sendJson(res, 200, { student_id: 'SV001', currency: 'VND', items: [], total_remaining: '5.000.000' });
  });

  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const res = await fetch(`${portal}/api/student-overview/SV001`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'partial');
  assert.equal(body.finance, null);
  assert.equal(body.errors[0].code, 'UPSTREAM_INVALID_RESPONSE');
});

test('inconsistent tuition statements preserve the profile and report invalid Finance data', async (t) => {
  let finance;
  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, SAMPLE_STUDENT));
  const financeApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, finance));
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });
  const url = portal + '/api/student-overview/SV001';
  const item = SAMPLE_FINANCE.items[0];
  const changedItem = (changes) => ({ items: [{ ...item, ...changes }] });
  const invalid = {
    'item debt omitted from total': { total_remaining: 0 },
    'empty list with positive total': { items: [] },
    'wrong statement currency': { currency: 'USD' },
    'wrong item currency': changedItem({ currency: 'USD' }),
    'blank tuition ID': changedItem({ tuition_id: '   ' }),
    'blank description': changedItem({ description: '   ' }),
    'paid more than due': changedItem({ amount_paid: 9000000 }),
    'item balance differs from due minus paid': { ...changedItem({ remaining: 0 }), total_remaining: 0 },
    'unknown payment status': changedItem({ payment_status: 'pending' }),
    'paid status despite remaining balance': changedItem({ payment_status: 'paid' }),
    'paid item marked overdue': changedItem({ amount_paid: item.amount_due, remaining: 0,
      payment_status: 'paid', is_overdue: true }),
    'invalid calendar date': changedItem({ due_date: '2026-02-29' }),
    'invalid date format': changedItem({ due_date: '15/12/2026' }),
  };
  for (const [name, changes] of Object.entries(invalid)) {
    await t.test(name, async () => {
      finance = { ...SAMPLE_FINANCE, ...changes };
      const response = await fetch(url);
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(body.status, 'partial');
      assert.deepEqual(body.student, SAMPLE_STUDENT);
      assert.equal(body.finance, null);
      assert.equal(body.errors[0].source, 'finance');
      assert.equal(body.errors[0].code, 'UPSTREAM_INVALID_RESPONSE');
    });
  }
  const paid = { ...item, amount_paid: item.amount_due, remaining: 0, payment_status: 'paid' };
  const unpaid = { ...item, tuition_id: 'HP002', amount_paid: 0, remaining: item.amount_due,
    payment_status: 'unpaid', due_date: '2028-02-29' };
  finance = { ...SAMPLE_FINANCE, items: [paid, unpaid], total_remaining: unpaid.remaining };
  const body = await (await fetch(url)).json();
  assert.equal(body.status, 'complete');
  assert.deepEqual(body.finance, finance);

  await t.test('duplicate tuition IDs are rejected even when the total adds up', async () => {
    finance = { ...SAMPLE_FINANCE, items: [item, { ...item, remaining: 0,
      amount_paid: item.amount_due, payment_status: 'paid' }], total_remaining: item.remaining };
    const response = await fetch(url);
    const result = await response.json();
    assert.equal(result.status, 'partial');
    assert.equal(result.errors[0].code, 'UPSTREAM_INVALID_RESPONSE');
  });
});

test('invalid Academic profile fields are rejected before calling Finance', async (t) => {
  let student = SAMPLE_STUDENT;
  let financeCalls = 0;
  const academicApiUrl = await startMockServer(t, (_req, res) => sendJson(res, 200, student));
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, SAMPLE_FINANCE);
  });
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl });

  for (const invalidStudent of [
    { ...SAMPLE_STUDENT, class_name: '   ' },
    { ...SAMPLE_STUDENT, major: '' },
    { ...SAMPLE_STUDENT, status: 'unknown' },
  ]) {
    student = invalidStudent;
    const response = await fetch(portal + '/api/student-overview/SV001');
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error.code, 'UPSTREAM_INVALID_RESPONSE');
  }
  assert.equal(financeCalls, 0);
});

test('health, ready, CORS preflight, and 404 route handling', async (t) => {
  let financeReady = true;
  let financeService = 'finance-api';
  const academicApiUrl = await startMockServer(t, (req, res) => {
    if (req.url === '/ready') return sendJson(res, 200, { status: 'ready', service: 'academic-api' });
    sendJson(res, 404, {});
  });
  const financeApiUrl = await startMockServer(t, (req, res) => {
    if (req.url === '/ready') {
      return financeReady
        ? sendJson(res, 200, { status: 'ready', service: financeService })
        : sendJson(res, 503, { error: { code: 'DATABASE_UNAVAILABLE' } });
    }
    sendJson(res, 404, {});
  });

  const portal = await startPortal(t, {
    academicApiUrl,
    financeApiUrl,
    corsAllowedOrigins: ['http://localhost:5173'],
  });

  const health = await fetch(`${portal}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', service: 'portal-api' });

  const readyOk = await fetch(`${portal}/ready`);
  assert.equal(readyOk.status, 200);
  assert.equal((await readyOk.json()).status, 'ready');

  financeService = 'academic-api';
  const wrongService = await fetch(portal + '/ready');
  assert.equal(wrongService.status, 503);
  financeService = 'finance-api';

  financeReady = false;
  const readyFail = await fetch(`${portal}/ready`);
  assert.equal(readyFail.status, 503);
  assert.deepEqual((await readyFail.json()).dependencies, {
    academic: 'ready',
    finance: 'unavailable',
  });

  const preflight = await fetch(`${portal}/api/student-overview/SV001`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5173' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
  assert.equal(preflight.headers.get('Access-Control-Expose-Headers'), 'X-Request-ID');

  const disallowed = await fetch(`${portal}/health`, {
    headers: { Origin: 'http://evil.example.com' },
  });
  assert.equal(disallowed.headers.get('Access-Control-Allow-Origin'), null);

  const notFound = await fetch(`${portal}/unknown-route`);
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).error.code, 'ROUTE_NOT_FOUND');
});

test('Finance outage: skip calls during cooldown, admit one probe, reopen on failure and recover', { timeout: 10000 }, async (t) => {
  let time = 0;
  let financeCalls = 0;
  let academicCalls = 0;
  let recover = false;
  const probeEntered = Promise.withResolvers();
  const probeResponse = Promise.withResolvers();
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    academicCalls++;
    sendJson(res, 200, SAMPLE_STUDENT);
  });
  const financeApiUrl = await startMockServer(t, async (_req, res) => {
    financeCalls++;
    if (financeCalls === 3) {
      probeEntered.resolve();
      await probeResponse.promise;
    }
    if (recover) return sendJson(res, 200, SAMPLE_FINANCE);
    res.writeHead(503).end('unavailable');
  });
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl, now: () => time,
    circuitFailureThreshold: 2, circuitCooldownMs: 100, financeTimeoutMs: 2000 });
  const lookup = async () => (await fetch(portal + '/api/student-overview/SV001')).json();
  async function expectPartial() {
    const body = await lookup();
    assert.equal(body.status, 'partial');
    assert.deepEqual(body.student, SAMPLE_STUDENT);
    assert.equal(body.finance, null);
    assert.equal(body.errors[0].code, 'UPSTREAM_UNAVAILABLE');
  }
  await expectPartial();
  await expectPartial();
  time = 99;
  await expectPartial();
  assert.equal(financeCalls, 2);
  assert.equal(academicCalls, 3);
  time = 100;
  const probe = expectPartial();
  try {
    await probeEntered.promise;
    await Promise.all([expectPartial(), expectPartial()]);
    assert.equal(financeCalls, 3);
  } finally {
    probeResponse.resolve();
    await probe;
  }
  recover = true;
  time = 199;
  await expectPartial();
  assert.equal(financeCalls, 3);
  time = 200;
  assert.equal((await lookup()).status, 'complete');
  assert.equal((await lookup()).status, 'complete');
  assert.equal(financeCalls, 5);
});

test('Academic 404 resets consecutive failures; open Academic circuit stops before Finance', async (t) => {
  let academicCalls = 0;
  let financeCalls = 0;
  let time = 0;
  let response = 429;
  const academicApiUrl = await startMockServer(t, (_req, res) => {
    academicCalls++;
    if (response === 404) return sendJson(res, 404, { error: { code: 'STUDENT_NOT_FOUND' } });
    sendJson(res, response, response === 200 ? SAMPLE_STUDENT : {});
  });
  const financeApiUrl = await startMockServer(t, (_req, res) => {
    financeCalls++;
    sendJson(res, 200, SAMPLE_FINANCE);
  });
  const portal = await startPortal(t, { academicApiUrl, financeApiUrl, now: () => time,
    circuitFailureThreshold: 2, circuitCooldownMs: 100 });
  const lookup = () => fetch(portal + '/api/student-overview/SV001');
  assert.equal((await lookup()).status, 503);
  response = 404;
  assert.equal((await lookup()).status, 404);
  response = 503;
  assert.equal((await lookup()).status, 503);
  assert.equal((await lookup()).status, 503);
  response = 200;
  const blocked = await lookup();
  assert.equal(blocked.status, 503);
  assert.equal((await blocked.json()).error.source, 'academic');
  assert.equal(academicCalls, 4);
  assert.equal(financeCalls, 0);
  time = 100;
  assert.equal((await (await lookup()).json()).status, 'complete');
  assert.equal(financeCalls, 1);
});

test('late failures from before an outage cannot reopen a recovered circuit', async () => {
  let time = 0;
  const states = [];
  const run = createCircuitBreaker({ failureThreshold: 1, cooldownMs: 100, now: () => time,
    onStateChange: (state) => states.push(state) });
  const stale = Promise.withResolvers();
  const pending = run(() => stale.promise);
  await run(() => ({ ok: false, kind: 'timeout' }));
  time = 100;
  await run(() => ({ ok: true, status: 200 }));
  stale.resolve({ ok: false, kind: 'network' });
  await pending;
  assert.deepEqual(states, ['open', 'half-open', 'closed']);
});

test('config loader validates modes, URLs, placeholders, and timeouts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'portal-backend-test-'));
  mkdirSync(join(dir, 'config'));
  const dirUrl = pathToFileURL(dir + '/');
  try {
    assert.throws(() => loadConfig('invalid', dirUrl), /Invalid run mode/);
    assert.throws(() => loadConfig('local', dirUrl), /Missing config\/\.env\.local/);

    writeFileSync(
      join(dir, 'config/.env.local'),
      'PORT=3000\nACADEMIC_API_URL=http://127.0.0.1:3001/\nFINANCE_API_URL=http://127.0.0.1:3002/\nACADEMIC_TIMEOUT_MS=2500\nFINANCE_TIMEOUT_MS=3500\n'
    );
    const cfg = loadConfig('local', dirUrl);
    assert.equal(cfg.port, 3000);
    assert.equal(cfg.host, '127.0.0.1');
    assert.equal(cfg.academicApiUrl, 'http://127.0.0.1:3001');
    assert.equal(cfg.financeApiUrl, 'http://127.0.0.1:3002');
    assert.equal(cfg.academicTimeoutMs, 2500);
    assert.equal(cfg.financeTimeoutMs, 3500);
    assert.equal(cfg.circuitFailureThreshold, 3);
    assert.equal(cfg.circuitCooldownMs, 10000);
    const withCircuit = 'ACADEMIC_API_URL=http://localhost:3001\nFINANCE_API_URL=http://localhost:3002\n';
    const configPath = join(dir, 'config/.env.local');
    writeFileSync(configPath, withCircuit + 'CIRCUIT_FAILURE_THRESHOLD=2\nCIRCUIT_COOLDOWN_MS=250\n');
    const tuned = loadConfig('local', dirUrl);
    assert.equal(tuned.circuitFailureThreshold, 2);
    assert.equal(tuned.circuitCooldownMs, 250);
    for (const invalid of ['CIRCUIT_FAILURE_THRESHOLD=0', 'CIRCUIT_COOLDOWN_MS=-1']) {
      writeFileSync(configPath, withCircuit + invalid);
      assert.throws(() => loadConfig('local', dirUrl), /Invalid CIRCUIT_/);
    }

    writeFileSync(
      join(dir, 'config/.env.remote'),
      'ACADEMIC_API_URL=https://REPLACE.example.com\nFINANCE_API_URL=https://fin.example.com\n'
    );
    assert.throws(() => loadConfig('remote', dirUrl), /placeholder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
