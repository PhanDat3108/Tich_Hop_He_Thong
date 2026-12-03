function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeSafeInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isValidStudentPayload(data, expectedStudentId) {
  return (
    isPlainObject(data) &&
    data.student_id === expectedStudentId &&
    typeof data.full_name === 'string' &&
    data.full_name.trim().length > 0 &&
    typeof data.class_name === 'string' &&
    typeof data.major === 'string' &&
    typeof data.status === 'string'
  );
}

export function isValidTuitionItem(item) {
  return (
    isPlainObject(item) &&
    typeof item.tuition_id === 'string' &&
    item.tuition_id.length > 0 &&
    typeof item.semester === 'string' &&
    typeof item.fee_code === 'string' &&
    typeof item.description === 'string' &&
    isNonNegativeSafeInt(item.amount_due) &&
    isNonNegativeSafeInt(item.amount_paid) &&
    isNonNegativeSafeInt(item.remaining) &&
    typeof item.currency === 'string' &&
    item.currency.length > 0 &&
    typeof item.due_date === 'string' &&
    typeof item.payment_status === 'string' &&
    typeof item.is_overdue === 'boolean'
  );
}

export function isValidFinancePayload(data, expectedStudentId) {
  return (
    isPlainObject(data) &&
    data.student_id === expectedStudentId &&
    typeof data.currency === 'string' &&
    data.currency.length > 0 &&
    Array.isArray(data.items) &&
    data.items.every(isValidTuitionItem) &&
    isNonNegativeSafeInt(data.total_remaining)
  );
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
}) {
  const url = `${baseUrl}/api/students/${encodeURIComponent(studentId)}`;
  const res = await fetchJson(url, { timeoutMs, requestId, fetchImpl });

  if (!res.ok) {
    if (res.kind === 'timeout') {
      return {
        ok: false,
        httpStatus: 504,
        code: 'UPSTREAM_TIMEOUT',
        message: 'Dịch vụ hồ sơ sinh viên phản hồi quá thời gian cho phép',
      };
    }
    if (res.kind === 'network') {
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

  if (res.status >= 500) {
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
}) {
  const url = `${baseUrl}/api/students/${encodeURIComponent(studentId)}/tuition`;
  const res = await fetchJson(url, { timeoutMs, requestId, fetchImpl });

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
    if (res.kind === 'network') {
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

  if (res.status >= 500) {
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
  timeoutMs,
  requestId,
  fetchImpl = fetch,
}) {
  const res = await fetchJson(`${baseUrl}/ready`, { timeoutMs, requestId, fetchImpl });
  if (!res.ok) {
    return res.kind === 'timeout' ? 'timeout' : 'unavailable';
  }
  return res.status === 200 && res.data?.status === 'ready' ? 'ready' : 'unavailable';
}
