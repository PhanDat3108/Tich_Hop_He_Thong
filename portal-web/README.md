# portal-web — React tra cứu hồ sơ và học phí (SV2)

Trang tra cứu chỉ đọc. Mỗi lượt tra cứu gọi **một** API của Portal: `GET /api/student-overview/:student_id`.

## Yêu cầu

- Node.js ≥ 22.21 (repo dùng 24)
- Portal (cổng 3000) đang chạy cùng Academic API (3001) và Finance API (3002). Xem `portal-backend/README.md`.

## Chạy local

```bash
cd portal-web
cp .env.example .env.local      # chỉ chứa VITE_PORTAL_API_URL
npm install
npm run dev -- --port 5173 --strictPort
```

Mở http://127.0.0.1:5173. Nếu chạy React ở origin khác, thêm chính xác origin đó vào `CORS_ALLOWED_ORIGINS`
trong `portal-backend/config/.env.local` rồi khởi động lại Portal. Đổi `.env.local` thì phải khởi động lại Vite.

## Hành vi chính

| Phản hồi Portal | Giao diện |
|---|---|
| Đang gửi | “Đang tra cứu…”, xóa kết quả của mã trước |
| 200 `complete`, có khoản | Hồ sơ + bảng học phí, tổng lấy từ `finance.total_remaining` |
| 200 `complete`, `items = []` | “Chưa có khoản học phí”, tổng 0 ₫ |
| 200 `partial`, `finance = null` | Giữ hồ sơ, cảnh báo “Tạm thời chưa lấy được học phí”, nút Thử lại (không hiển thị 0 ₫) |
| 400 `INVALID_STUDENT_ID` | Đánh dấu ô nhập, gợi ý SV001 |
| 404 `STUDENT_NOT_FOUND` | Báo không tìm thấy |
| 404 `ROUTE_NOT_FOUND` | Báo sai URL Portal / đường dẫn API |
| 502 / 503 / 504 | Lỗi dịch vụ Academic + Thử lại |
| 500, lỗi mạng, quá 10 giây | Thông báo tạm thời + Thử lại, kèm request ID nếu có |

- Mã nhập được `trim()` và chuyển chữ hoa trước khi gửi.
- Mỗi lượt có `AbortController` riêng: lượt mới hủy lượt cũ, chỉ lượt mới nhất cập nhật màn hình; rời trang thì hủy yêu cầu đang chạy.
- “Thử lại” gửi lại mã đang xem. Form không bị khóa theo `/ready`.

## Cấu trúc

- `src/api.js` — gọi Portal, timeout 10 giây
- `src/useStudentLookup.js` — quản lý lượt tra cứu, hủy, chống ghi đè
- `src/App.jsx` — form, hồ sơ, bảng học phí, các trạng thái lỗi
- `src/format.js` — định dạng tiền VND, ngày, nhãn trạng thái
