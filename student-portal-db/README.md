# PostgreSQL — Chủ đề 4: Academic + Finance

Bộ database cho bài tra cứu sinh viên và học phí. PostgreSQL 17, Node.js/Express ở tầng API, React ở tầng Portal. Đây là mã nguồn database và hướng dẫn triển khai, chưa bao gồm API/React.

## 1. Kiến trúc

- Academic là nguồn có thẩm quyền về hồ sơ và sự tồn tại của sinh viên.
- Finance quản lý nghĩa vụ học phí và tổng đã đóng giả lập.
- Portal chỉ gọi API, không có tài khoản database.
- Local dùng hai container PostgreSQL riêng để cô lập quyền và dễ dừng từng nguồn. Không cần cài PostgreSQL trực tiếp vào máy.
- Online tạo hai database (cùng một server hoặc hai server tùy nhà cung cấp). Không tự đồng bộ local với online.

```mermaid
erDiagram
    MAJORS ||--o{ CLASSES : contains
    CLASSES ||--o{ STUDENTS : contains
    SEMESTERS ||--o{ TUITION_FEES : contains
    STUDENTS {
        varchar student_id PK
        varchar full_name
        varchar class_code FK
    }
    TUITION_FEES {
        varchar tuition_id PK
        varchar student_id "business reference, NOT cross-DB FK"
        varchar semester_code FK
        numeric amount_due
        numeric amount_paid
    }
```

Không có FK giữa `students` và `tuition_fees` vì thuộc hai database độc lập. Bộ kiểm thử kiểm tra các mã trong dữ liệu seed khớp nhau. Trong hệ thống thật, cập nhật liên hệ này cần API/sự kiện và đối soát; không phải phạm vi bản demo tra cứu.

## 2. Chạy local

Yêu cầu: Docker Desktop đang chạy, Docker Compose v2 hỗ trợ `--wait`, Bash, Python 3.

Từ thư mục chứa README:

```bash
bash scripts/setup-local.sh
python3 scripts/export-local-env.py
```

Lần đầu tải image, tạo volume, schema và dữ liệu mẫu; tạo mật khẩu ngẫu nhiên trong `.env` với quyền file hạn chế. Các lần sau giữ nguyên volume/dữ liệu và chạy kiểm tra. Bài kiểm tra seed giả định bộ dữ liệu demo chưa bị thay đổi.

| Service | Host | Port mặc định | Database | Tài khoản API |
|---|---|---|---|---|
| Academic | 127.0.0.1 | 55431 | academic_db | academic_app |
| Finance | 127.0.0.1 | 55432 | finance_db | finance_app |

Port chỉ bind loopback, không mở database cho mạng ngoài. Có thể đổi port trong `.env` nếu trùng.

Mật khẩu API nằm trong `.env`: `ACADEMIC_APP_PASSWORD`, `FINANCE_APP_PASSWORD`. Có thể nhập host/port/database/user/password vào pgAdmin/DBeaver. Các bảng nằm trong schema **app**, không phải public.

Lệnh export tạo `.env.academic.local` và `.env.finance.local`; chép cấu hình tương ứng vào backend của SV3. Nếu API cũng chạy trong Docker, host phải là tên service và port 5432 trên cùng network, không dùng 127.0.0.1 bên trong container API.

### Các lệnh thường dùng

```bash
docker compose ps
docker compose stop
docker compose start
bash scripts/verify-local.sh
bash scripts/seed-local.sh
```

Seed dùng `ON CONFLICT DO NOTHING`: chạy lại không nhân đôi, không ghi đè bản ghi đã sửa. Muốn trở về đúng dữ liệu demo:

```bash
bash scripts/reset-local.sh --confirm-local-demo-reset
```

Reset chỉ xóa các hàng trong database local của project này rồi seed lại. Không xóa schema, role hoặc database khác. Không dùng cho dữ liệu thật.
Script kiểm tra thử việc truncate, seed và các bất biến dữ liệu trong transaction rồi rollback ở cả hai database trước khi commit từng database. Mỗi database được cập nhật nguyên tử, nên có thể chạy lại lệnh reset nếu mất kết nối giữa hai lần commit.

Xem dữ liệu bằng tài khoản quản trị local:

```bash
docker compose exec academic-db psql -U academic_owner -d academic_db -c 'SELECT * FROM app.student_profiles;'
docker compose exec finance-db psql -U finance_owner -d finance_db -c 'SELECT * FROM app.tuition_details;'
```

Owner local là tài khoản bootstrap của container, dùng migration/seed; **không dùng làm tài khoản API**. Các app role chỉ có SELECT, không thể INSERT/UPDATE/DELETE/CREATE. Nếu đổi mật khẩu trong `.env` sau khi volume đã tạo, PostgreSQL không tự đổi mật khẩu role; cần thao tác ALTER ROLE tương ứng.

## 3. Cấu trúc dữ liệu

### academic_db

- `app.majors`: `major_code` PK, `major_name` bắt buộc/không rỗng.
- `app.classes`: `class_code` PK, `major_code` FK, `cohort_year` từ 2000 đến 2100.
- `app.students`: `student_id` PK dạng SV + 3 chữ số; `full_name` bắt buộc; `class_code` FK; `status` active/suspended/graduated; `created_at`, `updated_at` kiểu timestamptz.
- `app.student_profiles`: view nối ba bảng, trả `student_id`, `full_name`, `class_name`, `major`, `status` và timestamps.

Mã SVxxx là quy ước dữ liệu giả lập, không phải định dạng mã thật của trường. Một sinh viên thuộc một lớp hiện tại; mô hình chưa lưu lịch sử chuyển lớp/ngành. Họ tên không unique vì có thể trùng nhau. Không thu thập thông tin cá nhân thật.

### finance_db

- `app.semesters`: mã YYYY-1/2/3, tên, ngày bắt đầu/kết thúc; kết thúc không trước bắt đầu.
- `app.tuition_fees`: `tuition_id` PK, `student_id` tham chiếu nghiệp vụ, `semester_code` FK, `fee_code`, mô tả, tiền phải đóng/đã đóng, VND, hạn đóng, timestamps.
- UNIQUE `(student_id, semester_code, fee_code)`: một khoản loại đó trong một học kỳ cho một sinh viên. Nếu cần nhiều khoản cùng loại, phải định nghĩa mã khoản khác hoặc thay đổi khóa nghiệp vụ có chủ đích.
- CHECK: phải đóng > 0; 0 <= đã đóng <= phải đóng; tiền tệ VND; mã đúng định dạng; các trường bắt buộc không null.
- `app.tuition_details`: view tính `remaining`, `payment_status`, `is_overdue`.
- `app.student_tuition_totals`: view tổng hợp các khoản theo sinh viên. Sinh viên không có khoản thu sẽ không có hàng trong view tổng; dùng `finance/query.sql` để API trả `items: []`, tổng 0.

Tiền dùng `NUMERIC(14,0)` chính xác, đơn vị VND. PostgreSQL có thể làm tròn đầu vào có phần lẻ khi ép kiểu numeric scale 0; nếu sau này thêm API ghi tiền phải kiểm tra số nguyên trước khi lưu. Bản hiện tại chỉ đọc, dữ liệu seed đều nguyên.

Không lưu `remaining`/tổng nợ riêng: view tính từ amount_due - amount_paid. Không dùng CURRENT_DATE trong CHECK cho quá hạn: `is_overdue` được tính khi truy vấn, theo ngày của session DB (mặc định container UTC). Nếu quy tắc theo ngày Việt Nam, cấu hình timezone cho session/API thành Asia/Ho_Chi_Minh.

`amount_paid` là số liệu xác nhận giả lập, không phải hệ thống xử lý thanh toán thật. Chưa triển khai giao dịch thanh toán, miễn giảm, hoàn tiền, đóng dư hoặc lịch sử điều chỉnh. Không cần các phần này cho chủ đề 4. Việc tạo khoản thu không tự đánh dấu đã thanh toán.

## 4. Dữ liệu kiểm thử

Tất cả tên và dữ liệu là giả lập. Bộ seed gồm **500 sinh viên (SV001–SV500), 15 lớp, 2 ngành, 2 học kỳ và 599 khoản học phí**. Có 50 sinh viên chưa có khoản học phí; SV999 luôn để trống để kiểm thử 404. Các mã SV001–SV010 giữ nguyên kịch bản ban đầu. Sinh viên SV011–SV500 có tên giả lập, số tiền và trạng thái đa dạng; tên có thể trùng nhưng mã sinh viên không trùng.

Để nâng bộ dữ liệu local cũ lên bản này, chạy `bash scripts/seed-local.sh` rồi `bash scripts/verify-local.sh`; không cần reset hoặc xóa dữ liệu cũ. Khi chạy seed online trực tiếp, dùng `psql --single-transaction -v ON_ERROR_STOP=1 -f academic/002_seed.sql` hoặc tệp Finance vào đúng database tương ứng, không chạy lại script khởi tạo schema.

| Mã | Tình huống | Tổng còn nợ VND |
|---|---|---:|
| SV001 | Đóng một phần | 5.000.000 |
| SV002 | Đóng đủ | 0 |
| SV003 | Chưa đóng | 9.000.000 |
| SV004 | Hai học kỳ | 13.000.000 |
| SV005 | Tồn tại ở Academic, không có khoản học phí | 0, items rỗng |
| SV006 | Đóng một phần, hạn 15/11/2026 | 7.500.000 |
| SV007 | Đóng đủ | 0 |
| SV008 | Đóng một phần | 4.000.000 |
| SV009 | Chưa đóng | 7.500.000 |
| SV010 | Hai học kỳ, một kỳ đã đóng đủ | 6.000.000 |
| SV999 | Không tồn tại ở Academic | Academic trả 404 |

Finance không có hồ sơ sinh viên nên không suy ra sinh viên không tồn tại từ danh sách học phí rỗng. Portal xác nhận qua Academic. Database không bị biến thành 0 đồng khi mất kết nối: lỗi kết nối phải được API/Portal xử lý riêng.

## 5. Hướng dẫn cho Node.js/Express

Mỗi dịch vụ tạo connection pool bằng role app riêng. Không sử dụng owner. Gửi `student_id` đã kiểm tra bằng tham số `$1`, không nối chuỗi SQL.

- Academic: SQL trong `academic/query.sql`; không có hàng => HTTP 404.
- Finance: SQL trong `finance/query.sql`; luôn có một hàng kết quả tổng hợp, kể cả danh sách rỗng.
- Các trường tiền trong query Finance cố ý trả chuỗi chính xác. Driver `pg` cũng thường trả NUMERIC dưới dạng chuỗi. Trước khi trả JSON theo hợp đồng có tiền dạng number, chuyển đổi và kiểm tra `Number.isSafeInteger(value)`; nếu vượt giới hạn phải báo lỗi/đổi hợp đồng, không âm thầm làm tròn.
- `count(*)` cũng là bigint: không mặc định tất cả giá trị SQL là JavaScript number.
- Không bật chế độ ghi log DATABASE_URL chứa mật khẩu.
- Cùng truy vấn Finance trả chi tiết và tổng trong một statement, tránh lấy hai kết quả khác thời điểm.

```js
function toSafeVnd(value) {
  if (!/^\d+$/.test(String(value))) throw new Error('Invalid VND value');
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('VND exceeds safe integer');
  return result;
}
// Finance: apply to item.amount_due, item.amount_paid, item.remaining,
// and total_remaining before sending JSON with numeric amounts.
```

## 6. Triển khai PostgreSQL online

Chưa tạo tài nguyên online: cần tài khoản nhà cung cấp và hai database trống. Không cần đưa database local ra Internet.

1. Tạo hai database riêng (hoặc hai project nếu nhà cung cấp chỉ cho một DB/project).
2. Lấy admin connection strings có TLS; ưu tiên kết nối trực tiếp cho migration.
3. Tạo mật khẩu app mới, không tái sử dụng mật khẩu local.
4. Tham khảo `online.env.example`; lưu biến thật trong `.env.online`, không commit. Nạp biến môi trường bằng công cụ shell/deploy của bạn. Nếu dùng `source`, tệp phải là shell đáng tin và URL phải được quote đúng.
5. Cài client `psql` và export bốn biến theo mẫu, rồi chạy:

```bash
bash scripts/setup-online.sh --initialize-empty-databases --seed-demo
```

Script kiểm tra schema app chưa tồn tại ở cả hai nơi trước khi tạo. Đây là migration đầu tiên, không phải script chạy mỗi lần boot. Khi cấu trúc thay đổi, tạo migration mới; không chạy lại 001_schema.sql lên DB đã có app schema.

Script cần quyền tạo schema/table và tạo role. Nếu nhà cung cấp hạn chế CREATE ROLE, tạo tài khoản chỉ đọc bằng giao diện quản trị của họ rồi áp dụng phần GRANT tương đương. Hai DB được khởi tạo riêng, không có transaction xuyên DB: nếu một bước thất bại, xem lỗi và hoàn thành phần còn thiếu có kiểm soát, không xóa dữ liệu để chạy lại.

`003_reader.sql` dùng role riêng `academic_app`/`finance_app`; trên server có sẵn các role trùng tên, phải kiểm tra quyền trước, vì script không thu hồi quyền cũ và không đổi mật khẩu role tồn tại. REVOKE CONNECT FROM PUBLIC có ảnh hưởng các tài khoản dựa vào quyền PUBLIC của database đó; chỉ dùng cho database mới dành riêng cho bài này.

6. API Academic dùng URL academic_app tới academic_db; Finance dùng finance_app tới finance_db. Giữ cấu hình TLS/CA do nhà cung cấp yêu cầu, không vô hiệu hóa kiểm tra chứng chỉ.
7. Chạy các truy vấn đọc và kiểm tra quyền không ghi được. Không chạy reset local script lên online.
8. Gửi URL API cho SV1/SV2, không gửi mật khẩu database cho Portal hoặc React.

## 7. Kiểm thử và giới hạn

`verify-local.sh` kiểm tra dữ liệu mẫu, JOIN hồ sơ, tổng tiền, danh sách rỗng, mã sai, FK, trùng khóa, tiền âm/đóng dư, timestamp, quyền app và mã sinh viên giữa hai bộ seed. Các thử nghiệm ghi trong tests dùng transaction ROLLBACK.

Image dùng PostgreSQL major 17. Khi triển khai ổn định có thể chốt image digest đã kiểm thử. Docker init chỉ chạy khi volume mới; sửa SQL trên đĩa không tự cập nhật database đã có.

Tài liệu tham chiếu: [PostgreSQL 17 — Constraints](https://www.postgresql.org/docs/17/ddl-constraints.html).

Minh chứng kiểm tra dữ liệu và quyền ứng dụng theo commit được lưu tại [docs/verification.txt](docs/verification.txt).
