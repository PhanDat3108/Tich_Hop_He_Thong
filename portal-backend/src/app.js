import express from 'express';
import { randomUUID } from 'node:crypto';
import { createCircuitBreaker, DEFAULT_FAILURE_THRESHOLD, DEFAULT_COOLDOWN_MS } from './circuit-breaker.js';
import {
  checkUpstreamReady,
  fetchAcademicStudent,
  fetchFinanceTuition,
} from './upstream.js';

const REQUEST_ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;
const STUDENT_ID_RE = /^SV[0-9]{3}$/;

export function createPortalApp({
  academicApiUrl,
  financeApiUrl,
  academicTimeoutMs = 4000,
  financeTimeoutMs = 4000,
  circuitFailureThreshold = DEFAULT_FAILURE_THRESHOLD,
  circuitCooldownMs = DEFAULT_COOLDOWN_MS,
  now = () => performance.now(),
  corsAllowedOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'],
  fetchImpl = fetch,
  logger = console.log,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  const allowedOrigins = new Set(corsAllowedOrigins);
  function breakerFor(source) {
    return createCircuitBreaker({
      failureThreshold: circuitFailureThreshold,
      cooldownMs: circuitCooldownMs,
      now,
      onStateChange: (state) => logger(JSON.stringify({ service: 'portal', event: 'circuit_breaker', source, state })),
    });
  }
  const academicBreaker = breakerFor('academic');
  const financeBreaker = breakerFor('finance');

  app.use((req, res, next) => {
    const incoming = req.get('X-Request-ID');
    req.requestId = incoming && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
    res.set('X-Request-ID', req.requestId).set('Cache-Control', 'no-store');

    const origin = req.get('Origin');
    if (origin && (allowedOrigins.has('*') || allowedOrigins.has(origin))) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Accept, Content-Type, X-Request-ID');
      res.set('Access-Control-Expose-Headers', 'X-Request-ID');
    }

    const start = performance.now();
    res.on('finish', () => {
      logger(
        JSON.stringify({
          service: 'portal',
          request_id: req.requestId,
          method: req.method,
          route: req.route?.path || 'unmatched',
          status: res.statusCode,
          duration_ms: Math.round(performance.now() - start),
        })
      );
    });

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    next();
  });

  const fail = (req, res, status, errorBody) =>
    res.status(status).json({
      request_id: req.requestId,
      error: errorBody,
    });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'portal-api' });
  });

  app.get('/ready', async (req, res) => {
    const [academic, finance] = await Promise.all([
      checkUpstreamReady({
        baseUrl: academicApiUrl,
        expectedService: 'academic-api',
        timeoutMs: academicTimeoutMs,
        requestId: req.requestId,
        fetchImpl,
      }),
      checkUpstreamReady({
        baseUrl: financeApiUrl,
        expectedService: 'finance-api',
        timeoutMs: financeTimeoutMs,
        requestId: req.requestId,
        fetchImpl,
      }),
    ]);

    const dependencies = { academic, finance };
    if (academic === 'ready' && finance === 'ready') {
      return res.json({ status: 'ready', service: 'portal-api', dependencies });
    }

    return res.status(503).json({
      request_id: req.requestId,
      status: 'degraded',
      service: 'portal-api',
      dependencies,
      error: {
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Một hoặc nhiều dịch vụ nguồn chưa sẵn sàng',
      },
    });
  });

  app.get('/api/student-overview/:student_id', async (req, res) => {
    const studentId = req.params.student_id.trim().toUpperCase();
    if (!STUDENT_ID_RE.test(studentId)) {
      return fail(req, res, 400, {
        code: 'INVALID_STUDENT_ID',
        message: 'Mã sinh viên phải có dạng SV001',
      });
    }

    // Sequential orchestration step 1: Academic API (authoritative for student existence)
    const academicResult = await fetchAcademicStudent({
      breaker: academicBreaker,
      baseUrl: academicApiUrl,
      studentId,
      timeoutMs: academicTimeoutMs,
      requestId: req.requestId,
      fetchImpl,
    });

    if (!academicResult.ok) {
      if (academicResult.clientError) {
        return fail(req, res, academicResult.httpStatus, {
          code: academicResult.code,
          message: academicResult.message,
        });
      }
      return fail(req, res, academicResult.httpStatus, {
        source: 'academic',
        code: academicResult.code,
        message: academicResult.message,
      });
    }

    // Sequential orchestration step 2: Finance API
    const financeResult = await fetchFinanceTuition({
      breaker: financeBreaker,
      baseUrl: financeApiUrl,
      studentId,
      timeoutMs: financeTimeoutMs,
      requestId: req.requestId,
      fetchImpl,
    });

    if (!financeResult.ok) {
      // Partial result: return student profile + explicit finance error, NEVER fabricate 0 debt.
      return res.status(200).json({
        request_id: req.requestId,
        status: 'partial',
        student: academicResult.student,
        finance: null,
        errors: [financeResult.error],
      });
    }

    return res.status(200).json({
      request_id: req.requestId,
      status: 'complete',
      student: academicResult.student,
      finance: financeResult.finance,
      errors: [],
    });
  });

  app.use((req, res) =>
    fail(req, res, 404, {
      code: 'ROUTE_NOT_FOUND',
      message: 'Endpoint không tồn tại',
    })
  );

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof URIError) {
      return fail(req, res, 400, {
        code: 'INVALID_REQUEST',
        message: 'Đường dẫn không hợp lệ',
      });
    }
    logger(
      JSON.stringify({
        service: 'portal',
        request_id: req.requestId,
        error: 'INTERNAL_ERROR',
      })
    );
    return fail(req, res, 500, {
      code: 'INTERNAL_ERROR',
      message: 'Không thể xử lý yêu cầu',
    });
  });

  return app;
}
