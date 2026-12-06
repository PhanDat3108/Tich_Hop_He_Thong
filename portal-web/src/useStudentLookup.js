import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchStudentOverview } from './api.js';

const IDLE = { phase: 'idle' };

/**
 * Quản lý lượt tra cứu: mỗi lượt có AbortController riêng, lượt mới hủy lượt cũ,
 * và chỉ lượt mới nhất được cập nhật kết quả / lỗi / trạng thái tải.
 *
 * state.phase:
 *  - 'idle'     chưa tra cứu
 *  - 'loading'  { id }
 *  - 'success'  { id, body, requestId }            HTTP 200 (complete hoặc partial)
 *  - 'error'    { id, http, code, message, requestId, kind }
 */
export function useStudentLookup() {
  const [state, setState] = useState(IDLE);
  const controllerRef = useRef(null);
  const seqRef = useRef(0);

  const lookup = useCallback(async (id) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++seqRef.current;
    const isLatest = () => seq === seqRef.current;

    setState({ phase: 'loading', id });
    try {
      const { http, body, requestId } = await fetchStudentOverview(id, controller.signal);
      if (!isLatest()) return;
      const validOk = http === 200 && body?.student?.student_id === id
        && (body.status === 'complete' || body.status === 'partial')
        && Array.isArray(body.errors);
      if (validOk && body.status === 'complete') {
        const finance = body.finance;
        const validFinance = finance?.student_id === id
          && finance.currency === 'VND'
          && Number.isSafeInteger(finance.total_remaining) && finance.total_remaining >= 0
          && Array.isArray(finance.items)
          && finance.items.every(item => item && Number.isSafeInteger(item.remaining) && item.remaining >= 0)
          && finance.items.reduce((sum, item) => sum + item.remaining, 0) === finance.total_remaining;
        if (!validFinance) {
          setState({
            phase: 'success', id, requestId,
            body: { ...body, status: 'partial', finance: null, errors: [{
              source: 'finance', code: 'UPSTREAM_INVALID_RESPONSE',
              message: 'Dữ liệu học phí trả về không hợp lệ',
            }] },
          });
          return;
        }
      }
      if (validOk) {
        setState({ phase: 'success', id, body, requestId });
      } else {
        setState({
          phase: 'error', kind: 'http', id, http,
          code: body?.error?.code || 'UNKNOWN',
          message: body?.error?.message || 'Phản hồi không đúng hợp đồng API',
          requestId,
        });
      }
    } catch (err) {
      if (!isLatest()) return;
      // Hủy do lượt mới hoặc rời màn hình: không cập nhật gì.
      if (err.name === 'AbortError' && controller.signal.aborted) return;
      const kind = err.name === 'TimeoutError' ? 'timeout' : err.name === 'InvalidJsonError' ? 'json' : 'network';
      setState({ phase: 'error', kind, id, http: err.http, code: null, message: err.message, requestId: err.requestId || null });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    seqRef.current++;
    setState(IDLE);
  }, []);

  // Rời màn hình: hủy yêu cầu còn chạy.
  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, lookup, reset };
}
