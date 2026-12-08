# Academic & Finance API — SV3

Hai API Node.js/Express sử dụng PostgreSQL đã chuẩn bị, dùng chung code ở local và online. Chưa bao gồm Portal backend (SV1) và React (SV2).

## Chạy local

Yêu cầu Node.js >=22.21 (khuyên dùng Node 24), npm; PostgreSQL đã chạy. Để thư mục `student-portal-api` cạnh `student-portal-db`.

Tại thư mục student-portal-api:

```bash
npm ci
npm run setup:local
```

Setup lấy mật khẩu app từ `.env` của project database, tạo hai tệp cấu hình local riêng, không ghi đè cấu hình đã có và không in mật khẩu. Máy mới chạy setup database trước. Không cần chép mật khẩu của người khác.

Mở hai terminal, đều ở thư mục student-portal-api:

```bash
npm run dev:local --workspace academic-api
```

```bash
npm run dev:local --workspace finance-api
```

Hoặc cd vào từng thư mục academic-api / finance-api và chạy `npm run dev:local`. Ctrl+C để dừng. Khi sửa code, khởi động lại; muốn tự tải lại có thể dùng `npm run watch:local --workspace academic-api` (hoặc finance-api), nếu môi trường hỗ trợ file watcher.

- Academic: http://127.0.0.1:3001/api/students/SV001
- Finance: http://127.0.0.1:3002/api/students/SV001/tuition
- Mỗi dịch vụ có /health (tiến trình sống) và /ready (lập kế hoạch truy vấn nghiệp vụ bằng tài khoản API để kiểm tra kết nối, cấu trúc truy vấn và quyền đọc).

## Chọn local / database online

Mỗi API có `config/.env.local` và `config/.env.remote-db` (tạo từ example). Chỉ cấu hình một lần rồi chọn lệnh:

```bash
npm run dev:remote-db --workspace academic-api
npm run dev:remote-db --workspace finance-api
```

Đây là API chạy trên máy bạn nhưng kết nối database online, KHÔNG phải deploy API. Thiếu file/URL thật sẽ dừng báo lỗi, không tự chuyển sang local. File được chọn là nguồn cấu hình có thẩm quyền, không bị DATABASE_URL cũ trong shell ghi đè.

Online dùng DB_SSL=verify, kiểm tra chứng chỉ TLS; nếu nhà cung cấp dùng CA riêng, đặt DB_SSL_CA_FILE. Bỏ các tham số sslmode/sslrootcert/sslcert/sslkey/ssl/uselibpqcompat khỏi URL và cấu hình TLS qua hai biến trên để tránh pg ghi đè SSL options. Tuyệt đối không tắt kiểm tra chứng chỉ để chữa lỗi kết nối.

Chuyển môi trường: Ctrl+C dừng API rồi chạy lệnh mới. Cổng 3001/3002 không thể đồng thời dùng bởi hai tiến trình cùng địa chỉ.

## Deploy API thật

Đặt root directory của mỗi dịch vụ trên hosting là `student-portal-api/`, nơi chứa shared, cả hai workspace và package-lock.

- Build/install: npm ci --omit=dev
- Start Academic: npm start --workspace academic-api
- Start Finance: npm start --workspace finance-api
- Đặt DATABASE_URL cho đúng app role/database, DB_SSL=verify và PORT do hosting cung cấp. HOST mặc định 0.0.0.0 ở chế độ deploy.
- Health check /health; readiness /ready.
- Không có database schema/seed/reset chạy tự động khi API boot.
- Mặc định local bind 127.0.0.1; trong container hoặc truy cập LAN phải đặt HOST phù hợp.
- Chưa deploy online trong bàn giao này vì chưa có hosting/URL database.

CORS không cần cho lời gọi server-to-server từ Portal. React nên gọi Portal backend, không gọi trực tiếp hai nguồn. Chưa có xác thực; chỉ dùng dữ liệu giả lập. Khi deploy, ưu tiên mạng nội bộ/giới hạn truy cập giữa backend nếu nền tảng hỗ trợ.

## Hợp đồng API

Academic GET /api/students/:student_id:
- 200: {student_id, full_name, class_name, major, status}
- 400 INVALID_STUDENT_ID: mã không theo SV + 3 chữ số. Trim/uppercase được thực hiện trước kiểm tra.
- 404 STUDENT_NOT_FOUND: mã hợp lệ nhưng không tồn tại.

Finance GET /api/students/:student_id/tuition:
- 200: {student_id, currency: "VND", items: [...], total_remaining: number}
- Mỗi item: tuition_id, semester, fee_code, description, amount_due, amount_paid, remaining, currency, due_date, payment_status, is_overdue.
- Không có khoản: items=[], tổng=0. SV999 cũng trả rỗng ở Finance; chỉ Academic biết sinh viên có tồn tại hay không.
- 400 khi sai định dạng.

Cả hai: 503 DATABASE_UNAVAILABLE / DATABASE_TIMEOUT khi DB lỗi; 500 INTERNAL_ERROR khi dữ liệu đầu ra không xử lý được; 404 ROUTE_NOT_FOUND cho endpoint sai. Không trả tiền 0 khi database lỗi.

Lỗi: {request_id, error: {code, message}}. Thành công giữ JSON ở trên, request ID nằm trong header X-Request-ID. ID hợp lệ do Portal gửi được giữ lại; nếu thiếu/sai thì tạo mới. Log có service, route, status, duration_ms và request_id, không ghi mật khẩu hoặc toàn bộ dữ liệu sinh viên.

Tiền được kiểm tra và chuyển từ NUMERIC chuỗi sang JavaScript safe integer. Truy vấn dùng $1. Finance lấy items/tổng trong cùng statement. Timezone database session là Asia/Ho_Chi_Minh.

`DB_CONNECT_TIMEOUT_MS` giới hạn thời gian lấy kết nối. `DB_QUERY_TIMEOUT_MS` giới hạn cả thời gian PostgreSQL thực thi lệnh và thời gian API chờ phản hồi sau khi gửi truy vấn. Hai biến mặc định là 3 giây. Nếu mất phản hồi, API trả HTTP 503 với mã `DATABASE_TIMEOUT` và pool loại bỏ kết nối lỗi. Portal có timeout HTTP riêng cho mỗi nguồn.

## Kiểm thử và bàn giao

```bash
npm test
npm run test:integration
```

Unit tests chạy với DB giả lập, integration tests dùng DB local và tài khoản app thật; không ghi/xóa dữ liệu seed. Integration tests mong đợi bộ 500 sinh viên / 599 học phí.

SV1 nhận hai URL API, hợp đồng này, các mã SV001 (5 triệu), SV002 (đóng đủ), SV004 (13 triệu), SV005 (chưa có học phí), SV999 (không tồn tại).

SV2 import `postman/source-apis.postman_collection.json`. Chỉ đổi biến academic_url/finance_url để gọi online. Mô phỏng dịch vụ ngừng: Ctrl+C API rồi chạy lại; mô phỏng DB local ngừng: dừng container database trong project DB, phối hợp trước nếu có người khác sử dụng.

Nguồn kỹ thuật: https://expressjs.com/en/starter/installing/ ; https://node-postgres.com/features/ssl ; https://nodejs.org/api/util.html#utilparseenvcontent

Kết quả kiểm thử theo commit, môi trường và đầu ra các lệnh được lưu tại [docs/verification.txt](docs/verification.txt).
