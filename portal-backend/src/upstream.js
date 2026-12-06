function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeSafeInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonBlankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidStudentPayload(data, expectedStudentId) {
  return (
    isPlainObject(data) &&
    data.student_id === expectedStudentId &&
    isNonBlankString(data.full_name) &&
    isNonBlankString(data.class_name) &&
    isNonBlankString(data.major) &&
    ['active', 'suspended', 'graduated'].includes(data.status)
  );
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  // Date can normalize an impossible day (such as February 30) into the next month.
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function paymentStatus(amountDue, amountPaid) {
  if (amountPaid === 0) return 'unpaid';
  if (amountPaid === amountDue) return 'paid';
  return 'partial';
}

export function isValidTuitionItem(item) {
  return (
    isPlainObject(item) &&
    isNonBlankString(item.tuition_id) &&
    isNonBlankString(item.semester) &&
    isNonBlankString(item.fee_code) &&
    isNonBlankString(item.description) &&
    isNonNegativeSafeInt(item.amount_due) &&
    item.amount_due > 0 &&
    isNonNegativeSafeInt(item.amount_paid) &&
    item.amount_paid <= item.amount_due &&
    item.remaining === item.amount_due - item.amount_paid &&
    item.currency === 'VND' &&
    isCalendarDate(item.due_date) &&
    item.payment_status === paymentStatus(item.amount_due, item.amount_paid) &&
    typeof item.is_overdue === 'boolean' &&
    (!item.is_overdue || item.remaining > 0)
  );
}

export function isValidFinancePayload(data, expectedStudentId) {
  if (!isPlainObject(data) || data.student_id !== expectedStudentId || data.currency !== 'VND' ||
      !isNonNegativeSafeInt(data.total_remaining) || !Array.isArray(data.items)) return false;

  const tuitionIds = new Set();
  let remaining = 0;
  for (const item of data.items) {
    if (!isValidTuitionItem(item) || tuitionIds.has(item.tuition_id)) return false;
    tuitionIds.add(item.tuition_id);
    remaining += item.remaining;
    if (!Number.isSafeInteger(remaining)) return false;
  }
  return remaining === data.total_remaining;
}

async function fetchJson(url, { timeoutMs, requestId, fetchImpl = fetch }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Request-ID': requestId,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return { ok: false, kind: 'timeout' };
    }
    return { ok: false, kind: 'network' };
  }

  let text;
  try {
    text = await response.text();
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return { ok: false, kind: 'timeout' };
    }
    return { ok: false, kind: 'network' };
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // Proxies can return a plain-text overload or gateway error.
    if (response.status === 429 || response.status >= 500) {
      return { ok: true, status: response.status, data: null };
    }
    return { ok: false, kind: 'invalid_json', status: response.status };
  }

  return { ok: true, status: response.status, data };
}

export async function fetchAcademicStudent({
  baseUrl,
  studentId,
  timeoutMs,
  requestId,
  fetchImpl = fetch,
  breaker = (call) => call(),
}) {
  const url = `${baseUrl}/api/students/${encodeURIComponent(studentId)}`;
  const res = await breaker(() => fetchJson(url, { timeoutMs, requestId, fetchImpl }));

  if (!res.ok) {
    if (res.kind === 'timeout') {
      return {
        ok: false,
        httpStatus: 504,
        code: 'UPSTREAM_TIMEOUT',
        message: 'Dịch vụ hồ sơ sinh viên phản hồi quá thời gian cho phép',
      };
    }
    if (res.kind === 'network' || res.kind === 'circuit_open') {
      return {
        ok: false,
        httpStatus: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Tạm thời không thể kết nối tới dịch vụ hồ sơ sinh viên',
      };
    }
    return {
      ok: false,
      httpStatus: 502,
      code: 'UPSTREAM_INVALID_RESPONSE',
      message: 'Dịch vụ hồ sơ sinh viên trả về dữ liệu không hợp lệ',
    };
  }

  if (res.status === 200) {
    if (!isValidStudentPayload(res.data, studentId)) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: 'Dữ liệu hồ sơ sinh viên trả về không đúng định dạng',
      };
    }
    return { ok: true, student: res.data };
  }

  if (res.status === 404 && res.data?.error?.code === 'STUDENT_NOT_FOUND') {
    return {
      ok: false,
      httpStatus: 404,
      code: 'STUDENT_NOT_FOUND',
      message: 'Không tìm thấy sinh viên',
      clientError: true,
    };
  }

  if (res.status === 400 && res.data?.error?.code === 'INVALID_STUDENT_ID') {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_STUDENT_ID',
      message: 'Mã sinh viên phải có dạng SV001',
      clientError: true,
    };
  }

  if (res.status === 503 && res.data?.error?.code === 'DATABASE_TIMEOUT') {
    return {
      ok: false,
      httpStatus: 504,
      code: 'UPSTREAM_TIMEOUT',
      message: 'Dịch vụ hồ sơ sinh viên phản hồi quá thời gian cho phép',
    };
  }

  if (res.status === 429 || res.status >= 500) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'UPSTREAM_UNAVAILABLE',
      message: 'Tạm thời không lấy được hồ sơ sinh viên',
    };
  }

  return {
    ok: false,
    httpStatus: 502,
    code: 'UPSTREAM_INVALID_RESPONSE',
    message: 'Dịch vụ hồ sơ sinh viên trả về phản hồi không hợp lệ',
  };
}

export async function fetchFinanceTuition({
  baseUrl,
  studentId,
  timeoutMs,
  requestId,
  fetchImpl = fetch,
  breaker = (call) => call(),
}) {
  const url = `${baseUrl}/api/students/${encodeURIComponent(studentId)}/tuition`;
  const res = await breaker(() => fetchJson(url, { timeoutMs, requestId, fetchImpl }));

  if (!res.ok) {
    if (res.kind === 'timeout') {
      return {
        ok: false,
        error: {
          source: 'finance',
          code: 'UPSTREAM_TIMEOUT',
          message: 'Tạm thời không lấy được học phí',
        },
      };
    }
    if (res.kind === 'network' || res.kind === 'circuit_open') {
      return {
        ok: false,
        error: {
          source: 'finance',
          code: 'UPSTREAM_UNAVAILABLE',
          message: 'Tạm thời không lấy được học phí',
        },
      };
    }
    return {
      ok: false,
      error: {
        source: 'finance',
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: 'Dữ liệu học phí trả về không hợp lệ',
      },
    };
  }

  if (res.status === 200) {
    if (!isValidFinancePayload(res.data, studentId)) {
      return {
        ok: false,
        error: {
          source: 'finance',
          code: 'UPSTREAM_INVALID_RESPONSE',
          message: 'Dữ liệu học phí trả về không hợp lệ',
        },
      };
    }
    return { ok: true, finance: res.data };
  }

  if (res.status === 503 && res.data?.error?.code === 'DATABASE_TIMEOUT') {
    return {
      ok: false,
      error: {
        source: 'finance',
        code: 'UPSTREAM_TIMEOUT',
        message: 'Tạm thời không lấy được học phí',
      },
    };
  }

  if (res.status === 429 || res.status >= 500) {
    return {
      ok: false,
      error: {
        source: 'finance',
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Tạm thời không lấy được học phí',
      },
    };
  }

  return {
    ok: false,
    error: {
      source: 'finance',
      code: 'UPSTREAM_INVALID_RESPONSE',
      message: 'Dữ liệu học phí trả về không hợp lệ',
    },
  };
}

export async function checkUpstreamReady({
  baseUrl,
  expectedService,
  timeoutMs,
  requestId,
  fetchImpl = fetch,
}) {
  const res = await fetchJson(`${baseUrl}/ready`, { timeoutMs, requestId, fetchImpl });
  if (!res.ok) {
    return res.kind === 'timeout' ? 'timeout' : 'unavailable';
  }
  return res.status === 200 && res.data?.status === 'ready' && res.data.service === expectedService
    ? 'ready' : 'unavailable';
}
