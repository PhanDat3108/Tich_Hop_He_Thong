const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
export const money = (n) => vnd.format(Number(n) || 0);

// due_date là ngày lịch YYYY-MM-DD: tách chuỗi, không đưa qua Date để tránh lệch múi giờ.
export const calendarDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s || '—';
};

export const STUDENT_STATUS = {
  active: 'Đang học',
  suspended: 'Tạm dừng',
  graduated: 'Đã tốt nghiệp',
};

export const PAYMENT_STATUS = {
  paid: 'Đã đóng đủ',
  partial: 'Đóng một phần',
  unpaid: 'Chưa đóng',
};

export const FINANCE_ERROR = {
  UPSTREAM_UNAVAILABLE: 'Dịch vụ học phí tạm thời không khả dụng.',
  UPSTREAM_TIMEOUT: 'Dịch vụ học phí phản hồi quá thời gian chờ.',
  UPSTREAM_INVALID_RESPONSE: 'Dịch vụ học phí trả dữ liệu không hợp lệ.',
};
