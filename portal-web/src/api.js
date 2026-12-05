const BASE = (import.meta.env.VITE_PORTAL_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');

// Portal gọi Academic rồi Finance tuần tự, mỗi nguồn timeout 4 giây → frontend chờ tối đa 10 giây.
export const CLIENT_TIMEOUT_MS = 10_000;

export const normalizeId = (raw) => raw.trim().toUpperCase();

/**
 * Một lần gọi cho mỗi lượt tra cứu.
 * Trả { kind: 'response', http, body, requestId } hoặc ném lỗi (AbortError / TimeoutError / TypeError mạng / JSON lỗi).
 */
export async function fetchStudentOverview(studentId, signal) {
  const res = await fetch(`${BASE}/api/student-overview/${encodeURIComponent(studentId)}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(CLIENT_TIMEOUT_MS)]),
    headers: { Accept: 'application/json' },
  });
  const requestId = res.headers.get('X-Request-ID');
  let body = null;
  try {
    body = await res.json();
  } catch {
    const err = new Error('Phản hồi không phải JSON hợp lệ');
    err.name = 'InvalidJsonError';
    err.http = res.status;
    err.requestId = requestId;
    throw err;
  }
  return { http: res.status, body, requestId: body?.request_id || requestId };
}

export const PORTAL_URL = BASE;
