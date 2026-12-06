import { useId, useState } from 'react';
import { normalizeId, PORTAL_URL } from './api.js';
import { useStudentLookup } from './useStudentLookup.js';
import { money, calendarDate, STUDENT_STATUS, PAYMENT_STATUS, FINANCE_ERROR } from './format.js';

const QUICK_IDS = ['SV001', 'SV002', 'SV004', 'SV005'];

export default function App() {
  const inputId = useId();
  const [value, setValue] = useState('');
  const [emptyError, setEmptyError] = useState(false);
  const { state, lookup, reset } = useStudentLookup();

  const submit = (raw) => {
    const id = normalizeId(raw);
    if (!id) { reset(); setEmptyError(true); return; }
    setEmptyError(false);
    lookup(id);
  };
  const onSubmit = (e) => { e.preventDefault(); submit(value); }; // nút "Tra cứu" và phím Enter
  const pick = (id) => { setValue(id); submit(id); };
  const retry = () => state.id && lookup(state.id); // gửi lại mã đang xem

  const invalidId = state.phase === 'error' && state.code === 'INVALID_STUDENT_ID';
  const bad = invalidId || emptyError;
  const hintId = `${inputId}-hint`;

  return (
    <>
      <header className="masthead band">
        <div className="masthead-in">
          <div className="brand">
            <span className="seal" aria-hidden="true">SP</span>
            <div>
              <p className="brand-name">Student Portal</p>
              <p className="brand-sub">Cổng tra cứu hồ sơ và học phí</p>
            </div>
          </div>
          <h1>Tra cứu hồ sơ và học phí</h1>
          <p className="lede">Nhập mã sinh viên để xem thẻ sinh viên và các khoản học phí đã ghi nhận.</p>
          <form className="search" onSubmit={onSubmit} noValidate>
            <label htmlFor={inputId}>Mã sinh viên</label>
            <div className="search-row">
              <input
                id={inputId}
                value={value}
                onChange={(e) => { setValue(e.target.value); setEmptyError(false); }}
                placeholder="VD: SV001"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={bad}
                aria-describedby={hintId}
                className={bad ? 'invalid' : ''}
              />
              {/* Không khóa nút khi đang tải: đổi mã phải hủy lượt cũ và tra lượt mới ngay (TC11) */}
              <button type="submit" className="primary">Tra cứu</button>
            </div>
            <p id={hintId} className={bad ? 'hint hint-error' : 'hint'}>
              {emptyError
                ? 'Vui lòng nhập mã sinh viên.'
                : invalidId
                  ? 'Mã không đúng định dạng. Mã gồm “SV” và 3 chữ số, ví dụ SV001.'
                  : 'Mã gồm “SV” và 3 chữ số. Không phân biệt chữ hoa, chữ thường.'}
            </p>
          </form>
        </div>
      </header>

      <main className="band body" aria-live="polite">
        <Result state={state} onRetry={retry} onPick={pick} />
      </main>

      <footer className="band foot">
        <p>Dữ liệu chỉ đọc từ Academic và Finance qua Portal · {PORTAL_URL}</p>
      </footer>
    </>
  );
}

function Result({ state, onRetry, onPick }) {
  if (state.phase === 'idle') {
    return (
      <section className="panel idle">
        <h2>Chưa có kết quả tra cứu</h2>
        <p>Nhập mã ở ô phía trên rồi bấm “Tra cứu” hoặc Enter, hoặc chọn nhanh một mã có sẵn.</p>
        <div className="quick">
          <span>Dữ liệu demo:</span>
          {QUICK_IDS.map((id) => (
            <button key={id} type="button" className="chip" onClick={() => onPick(id)}>{id}</button>
          ))}
        </div>
      </section>
    );
  }
  if (state.phase === 'loading') {
    return (
      <div className="layout">
        <p className="loading-line" role="status">Đang tra cứu {state.id}…</p>
        <div className="panel skeleton card-sk" aria-hidden="true" />
        <div className="panel skeleton stmt-sk" aria-hidden="true" />
      </div>
    );
  }
  if (state.phase === 'error') return <LookupError state={state} onRetry={onRetry} />;

  const { body, requestId } = state;
  return (
    <div className="layout">
      <StudentCard student={body.student} />
      {body.status === 'partial' || body.finance == null
        ? <FinanceUnavailable errors={body.errors} requestId={requestId} onRetry={onRetry} />
        : <Statement finance={body.finance} />}
    </div>
  );
}

function initials(name = '') {
  const w = name.trim().split(/\s+/);
  return ((w.at(-1)?.[0] || '') + (w.length > 1 ? w[0][0] : '')).toUpperCase();
}

function StudentCard({ student }) {
  return (
    <article className="panel idcard" aria-label="Thẻ sinh viên">
      <div className="idcard-top">
        <span>Thẻ sinh viên</span>
        <span className={`status st-${student.status}`}>{STUDENT_STATUS[student.status] || student.status}</span>
      </div>
      <div className="idcard-main">
        <div className="avatar" aria-hidden="true">{initials(student.full_name)}</div>
        <div>
          <p className="sid">{student.student_id}</p>
          <h2 className="name">{student.full_name}</h2>
        </div>
      </div>
      <dl className="facts">
        <div><dt>Lớp</dt><dd>{student.class_name}</dd></div>
        <div><dt>Ngành</dt><dd>{student.major}</dd></div>
      </dl>
    </article>
  );
}

function Statement({ finance }) {
  const items = finance.items || [];
  const due = items.reduce((s, it) => s + Number(it.amount_due || 0), 0);
  const paid = items.reduce((s, it) => s + Number(it.amount_paid || 0), 0);
  const remaining = finance.total_remaining; // tổng còn lại lấy từ Finance
  const pct = due > 0 ? Math.round((paid / due) * 100) : 0;

  return (
    <article className="panel stmt" aria-label="Phiếu học phí">
      <div className="stmt-head">
        <h2>Phiếu học phí</h2>
        <span className="cur">{finance.currency || 'VND'}</span>
      </div>

      <div className="hero">
        <p className="hero-label">Còn phải đóng</p>
        <p className={remaining > 0 ? 'hero-num owe' : 'hero-num'}>{money(remaining)}</p>
        {items.length > 0 && remaining === 0 && <p className="hero-note">Đã đóng đủ các khoản đã ghi nhận.</p>}
      </div>

      {items.length === 0 ? (
        <p className="empty">Chưa có khoản học phí.</p>
      ) : (
        <>
          <div className="meter" role="img" aria-label={`Đã đóng ${pct}% tổng phải thu`}>
            <div className="meter-bar"><span style={{ width: `${pct}%` }} /></div>
            <div className="meter-legend">
              <p><i className="k paid" />Đã đóng <b>{money(paid)}</b></p>
              <p><i className="k due" />Phải thu <b>{money(due)}</b></p>
              <p className="pct">{pct}%</p>
            </div>
          </div>

          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th>Khoản thu</th>
                  <th className="num">Phải thu</th>
                  <th className="num">Đã đóng</th>
                  <th className="num">Còn lại</th>
                  <th>Hạn</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const p = it.amount_due > 0 ? Math.min(100, (it.amount_paid / it.amount_due) * 100) : 100;
                  return (
                    <tr key={it.tuition_id}>
                      <td data-l="Khoản thu" className="item">
                        <span className="item-name">{it.description}</span>
                        <span className="item-sem">Học kỳ {it.semester}</span>
                        <span className="mini" aria-hidden="true"><span style={{ width: `${p}%` }} /></span>
                      </td>
                      <td data-l="Phải thu" className="num">{money(it.amount_due)}</td>
                      <td data-l="Đã đóng" className="num">{money(it.amount_paid)}</td>
                      <td data-l="Còn lại" className={it.remaining > 0 ? 'num owe' : 'num'}>{money(it.remaining)}</td>
                      <td data-l="Hạn" className="nowrap">{calendarDate(it.due_date)}</td>
                      <td data-l="Trạng thái">
                        <span className="tags">
                          <span className={`tag pay-${it.payment_status}`}>{PAYMENT_STATUS[it.payment_status] || it.payment_status}</span>
                          {it.is_overdue && <span className="tag overdue">Quá hạn</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </article>
  );
}

function FinanceUnavailable({ errors = [], requestId, onRetry }) {
  const err = errors.find((e) => e.source === 'finance') || errors[0];
  return (
    <article className="panel stmt warn" role="alert" aria-label="Phiếu học phí">
      <div className="stmt-head"><h2>Phiếu học phí</h2></div>
      <div className="notice">
        <p className="notice-title">Tạm thời chưa lấy được học phí</p>
        <p>{FINANCE_ERROR[err?.code] || err?.message || 'Dịch vụ học phí chưa phản hồi.'} Hồ sơ vẫn hiển thị đầy đủ. Số tiền chưa được hiển thị để tránh sai lệch.</p>
        <Meta code={err?.code} requestId={requestId} />
        <button type="button" className="secondary" onClick={onRetry}>Thử lại</button>
      </div>
    </article>
  );
}

function LookupError({ state, onRetry }) {
  const { http, code, kind, id, requestId } = state;
  let title, detail, canRetry = true;

  if (code === 'INVALID_STUDENT_ID') {
    title = 'Mã sinh viên không hợp lệ'; detail = 'Hãy nhập theo mẫu SV001.'; canRetry = false;
  } else if (code === 'STUDENT_NOT_FOUND') {
    title = `Không tìm thấy sinh viên ${id}`; detail = 'Kiểm tra lại mã sinh viên.'; canRetry = false;
  } else if (code === 'ROUTE_NOT_FOUND') {
    title = 'Sai đường dẫn API'; detail = `Kiểm tra VITE_PORTAL_API_URL (${PORTAL_URL}) và đường dẫn /api/student-overview.`; canRetry = false;
  } else if (http === 503) {
    title = 'Dịch vụ hồ sơ tạm thời không khả dụng'; detail = 'Academic chưa sẵn sàng. Vui lòng thử lại sau ít phút.';
  } else if (http === 504) {
    title = 'Dịch vụ hồ sơ phản hồi quá thời gian chờ'; detail = 'Academic phản hồi chậm. Vui lòng thử lại.';
  } else if (http === 502) {
    title = 'Dịch vụ hồ sơ trả dữ liệu không hợp lệ'; detail = 'Vui lòng thử lại hoặc báo nhóm phụ trách.';
  } else if (kind === 'timeout') {
    title = 'Tra cứu quá thời gian chờ'; detail = 'Portal chưa phản hồi sau 10 giây. Vui lòng thử lại.';
  } else if (kind === 'network') {
    title = 'Không kết nối được tới Portal'; detail = `Kiểm tra Portal tại ${PORTAL_URL} đang chạy và CORS cho phép trang này.`;
  } else {
    title = 'Đã có lỗi tạm thời'; detail = 'Vui lòng thử lại.';
  }

  return (
    <section className={`panel errbox ${canRetry ? 'is-error' : 'is-info'}`} role="alert">
      <h2>{title}</h2>
      <p>{detail}</p>
      <Meta http={http} code={code} requestId={requestId} />
      {canRetry && <button type="button" className="secondary" onClick={onRetry}>Thử lại</button>}
    </section>
  );
}

function Meta({ http, code, requestId }) {
  if (!http && !code && !requestId) return null;
  return (
    <dl className="meta">
      {http && <div><dt>HTTP</dt><dd>{http}</dd></div>}
      {code && <div><dt>Mã lỗi</dt><dd>{code}</dd></div>}
      {requestId && <div><dt>Request ID</dt><dd className="rid">{requestId}</dd></div>}
    </dl>
  );
}
