import express from 'express';
import { randomUUID } from 'node:crypto';

export function safeVnd(value) {
  if (!/^\d+$/.test(String(value))) throw new Error('Invalid monetary data');
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Monetary value exceeds safe integer');
  return result;
}
export function createApp({ service, db, sql, logger = console.log }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use((req, res, next) => {
    const incoming = req.get('X-Request-ID');
    req.requestId = incoming && /^[A-Za-z0-9_.-]{1,80}$/.test(incoming) ? incoming : randomUUID();
    res.set('X-Request-ID', req.requestId).set('Cache-Control', 'no-store');
    const start = performance.now();
    res.on('finish', () => logger(JSON.stringify({ service, request_id: req.requestId,
      route: req.route?.path || 'unmatched', status: res.statusCode, duration_ms: Math.round(performance.now()-start) })));
    next();
  });
  const fail = (req,res,status,code,message) => res.status(status).json({request_id:req.requestId,error:{code,message}});
  function databaseFailure(req, res, err) {
    const timedOut = err.code === '57014' || /timeout|timed out/i.test(err.message || '');
    if (timedOut) return fail(req, res, 503, 'DATABASE_TIMEOUT', 'Database phản hồi quá thời gian cho phép');
    return fail(req, res, 503, 'DATABASE_UNAVAILABLE', 'Không thể lấy dữ liệu từ database');
  }
  app.get('/health', (_req,res) => res.json({status:'ok',service:service+'-api'}));
  // Plan the business query as the API role to check its columns and read privileges.
  const readinessSql = 'EXPLAIN ' + sql;
  app.get('/ready', async (req,res) => {
    try { await db.query(readinessSql, ['SV001']); res.json({status:'ready',service:service+'-api'}); }
    catch (err) { databaseFailure(req, res, err); }
  });
  const route = service === 'academic' ? '/api/students/:student_id' : '/api/students/:student_id/tuition';
  app.get(route, async (req,res,next) => {
    const studentId = req.params.student_id.trim().toUpperCase();
    if (!/^SV[0-9]{3}$/.test(studentId)) return fail(req,res,400,'INVALID_STUDENT_ID','Mã sinh viên phải có dạng SV001');
    let result;
    try { result = await db.query(sql, [studentId]); }
    catch (err) { return databaseFailure(req, res, err); }
    if (service === 'academic') {
      if (!result.rows.length) return fail(req,res,404,'STUDENT_NOT_FOUND','Không tìm thấy sinh viên');
      return res.json(result.rows[0]);
    }
    try {
      const row = result.rows[0];
      if (!row || row.student_id !== studentId || !Array.isArray(row.items)) throw new Error('Invalid database result');
      const items = row.items.map(item => ({...item, amount_due:safeVnd(item.amount_due),
        amount_paid:safeVnd(item.amount_paid),remaining:safeVnd(item.remaining)}));
      const total = safeVnd(row.total_remaining);
      res.json({student_id:studentId,currency:'VND',items,total_remaining:total});
    } catch(err) { next(err); }
  });
  app.use((req,res) => fail(req,res,404,'ROUTE_NOT_FOUND','Endpoint không tồn tại'));
  app.use((err,req,res,_next) => {
    if (res.headersSent) return _next(err);
    if (err instanceof URIError) return fail(req,res,400,'INVALID_REQUEST','Đường dẫn không hợp lệ');
    logger(JSON.stringify({service,request_id:req.requestId,error:'INTERNAL_ERROR'}));
    fail(req,res,500,'INTERNAL_ERROR','Không thể xử lý yêu cầu');
  });
  return app;
}
