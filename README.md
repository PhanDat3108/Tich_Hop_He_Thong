# Student Integration Project

Bài tập lớn chủ đề 4: tích hợp ứng dụng qua REST API và Portal.

## Phạm vi hiện tại

- PostgreSQL: Academic và Finance độc lập; 500 sinh viên, 599 khoản học phí giả lập.
- Academic API và Finance API: Node.js/Express, truy vấn có tham số, tài khoản chỉ đọc, kiểm tra đầu vào, lỗi database và request ID.
- Cấu hình local/remote database, kiểm thử tự động và Postman Collection.
- Portal backend tổng hợp hồ sơ và học phí qua HTTP. Các API phục vụ tra cứu dữ liệu mẫu ở chế độ chỉ đọc.
- Giao diện React tra cứu qua Portal trong portal-web/. Môi trường demo hiện chạy local.

## Cấu trúc

```text
student-portal-db/       Schema, seed, Docker Compose, script và kiểm thử SQL
student-portal-api/      Academic API, Finance API, shared code, tests, Postman
portal-backend/          Portal API tổng hợp, tests và Postman
portal-web/              React, form tra cứu và hiển thị hồ sơ/học phí
```

Giữ các thư mục cạnh nhau vì script setup API đọc cấu hình từ `student-portal-db/`.

## Cài đặt lần đầu

Yêu cầu Docker Desktop đang chạy, Node.js 24 (hoặc >=22.21), npm, Python 3 và Bash. Windows dùng môi trường Bash/WSL có thể gọi Docker và Python.

Tại thư mục gốc repository:

```bash
cd student-portal-db
bash scripts/setup-local.sh
cd ../student-portal-api
npm ci
npm run setup:local
```

Setup tạo mật khẩu database riêng trên máy và cấu hình API. Không cần xin hoặc dùng mật khẩu máy người khác.

Mở hai terminal tại `student-portal-api`:

```bash
npm run dev:local --workspace academic-api
```

```bash
npm run dev:local --workspace finance-api
```

Thử Academic tại `http://127.0.0.1:3001/api/students/SV001` và Finance tại `http://127.0.0.1:3002/api/students/SV001/tuition`. Cổng database là 55431/55432. Database giữ dữ liệu trong Docker volumes, không nằm trong Git.

Mở terminal thứ ba ở thư mục gốc để chạy Portal:

```bash
cd portal-backend
npm ci
npm run setup:local
npm run dev:local
```

Tra cứu tại `http://127.0.0.1:3000/api/student-overview/SV001`. Hai nguồn được gọi tuần tự, mặc định tối đa 4 giây cho mỗi nguồn. Frontend nên chờ lâu hơn tổng hai timeout, ví dụ 10 giây với cấu hình mặc định.

Các lần sau khởi động database bằng `docker compose up -d --wait` trong `student-portal-db`, rồi chạy API. Ctrl+C để dừng từng API; `docker compose stop` dừng database nhưng giữ dữ liệu.

## Chạy giao diện

Mở terminal thứ tư tại thư mục gốc repo:

```bash
cd portal-web
npm ci
npm run dev
```

Mở http://127.0.0.1:5173. URL Portal mặc định là http://127.0.0.1:3000.
Nếu đổi cổng Portal, đặt VITE_PORTAL_API_URL trong portal-web/.env.local rồi khởi động lại Vite.

## Kiểm thử

Tại `student-portal-api`:

```bash
npm test
npm run test:integration
```

Integration tests cần database local và bộ seed mặc định. Dùng Postman Collection trong `student-portal-api/postman/` để kiểm tra thủ công hoặc chạy collection.

Chạy cùng hai lệnh trong `portal-backend/` để kiểm thử Portal. Bộ integration của Portal cần cả hai API nguồn đang chạy.

## Local và online

Cấu hình local đã được setup tự động. Với online, tạo database riêng, chạy schema/seed rồi cấu hình từng API theo file `.env.remote-db.example`; không commit URL chứa mật khẩu. Chưa có tài nguyên online được triển khai.

Đọc [hướng dẫn database](student-portal-db/README.md) và [hướng dẫn API/hợp đồng](student-portal-api/README.md).

## Làm việc nhóm

- Dùng nhánh riêng cho từng phần; merge qua pull request sau khi kiểm thử.
- Thống nhất endpoint, JSON, mã trạng thái trước khi thay đổi hợp đồng.
- Mỗi người tự kiểm tra phần mình; kiểm thử toàn luồng sau khi ghép Portal/React.
- Chỉ dùng dữ liệu giả lập; không commit `.env`, mật khẩu, chứng chỉ riêng, `node_modules` hoặc file ZIP.
- Commit `package-lock.json`, SQL, tests, tài liệu và các file `.example`.

## Repository nhóm

Repository: https://github.com/PhanDat3108/Tich_Hop_He_Thong

- `main`: mã đã được tích hợp.
- `codex/source-apis`: nhánh triển khai ban đầu cho PostgreSQL và hai API nguồn.
- Tạo nhánh riêng khi làm Portal/React; kiểm thử và review trước khi merge về main.

Thành viên mới có thể clone với tên thư mục cố định:

```bash
git clone https://github.com/PhanDat3108/Tich_Hop_He_Thong.git student-integration-project
cd student-integration-project
```

Sau đó làm theo phần cài đặt ở trên. Remote không chứa mật khẩu hoặc dữ liệu volume Docker; setup sẽ tạo dữ liệu mẫu và cấu hình riêng trên máy thành viên.
