# Portal Backend API — SV1

Dịch vụ tổng hợp (Aggregator / BFF) cho **Chủ đề 4 — Tích hợp ứng dụng qua REST API và Portal**.

Portal Backend nhận yêu cầu từ React (`portal-web`, SV2), gọi tuần tự **Academic API** rồi **Finance API** (SV3) qua HTTP và trả về dữ liệu tổng hợp. Portal **không kết nối trực tiếp database**.

```text
React (SV2, :5173) ──▶ Portal Backend (SV1, :3000)
                         ├── 1. Academic API (SV3, :3001) ──▶ academic_db
                         └── 2. Finance API  (SV3, :3002) ──▶ finance_db
```

## Cài đặt và chạy local

Yêu cầu Node.js >= 22.21 (khuyên dùng Node 24) và hai API nguồn (`3001`, `3002`) đang chạy.

Tại thư mục `portal-backend/`:

```bash
npm ci
npm run setup:local
npm run dev:local
```

- `npm run setup:local` tạo `config/.env.local` từ `config/.env.local.example` (không ghi đè nếu đã có).
- `npm run watch:local` bật tự khởi động lại khi sửa mã nguồn.
- `npm run dev:remote` đọc `config/.env.remote` khi trỏ sang URL Academic/Finance online.
- `npm start` chạy chế độ `deploy` (đọc biến môi trường từ hosting, `HOST` mặc định `0.0.0.0`).

## Biến cấu hình

| Biến | Mặc định (local) | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `3000` | Cổng lắng nghe của Portal API |
| `HOST` | `127.0.0.1` (`0.0.0.0` khi `deploy`) | Địa chỉ bind |
| `ACADEMIC_API_URL` | `http://127.0.0.1:3001` | Base URL của Academic API |
| `FINANCE_API_URL` | `http://127.0.0.1:3002` | Base URL của Finance API |
| `ACADEMIC_TIMEOUT_MS` | `4000` | Timeout HTTP gọi Academic (ms) |
| `FINANCE_TIMEOUT_MS` | `4000` | Timeout HTTP gọi Finance (ms) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Danh sách origin frontend được phép (phân cách bằng dấu phẩy) |

## Hợp đồng API (bàn giao cho SV2)

### 1. Health & Readiness

- `GET /health` → `200 { "status": "ok", "service": "portal-api" }`
- `GET /ready` → kiểm tra `/ready` của cả Academic và Finance:
  - `200`: `{ "status": "ready", "service": "portal-api", "dependencies": { "academic": "ready", "finance": "ready" } }`
  - `503`: trả `status: "degraded"` và trạng thái từng dịch vụ nguồn.

### 2. Tổng hợp hồ sơ & học phí sinh viên

`GET /api/student-overview/:student_id`

- Tự động trim khoảng trắng và chuyển chữ hoa (`" sv001 "` → `"SV001"`).
- Header `X-Request-ID`: giữ nguyên nếu hợp lệ (`[A-Za-z0-9_.-]{1,80}`), ngược lại tạo UUID mới và truyền cùng ID đó xuống cả Academic API lẫn Finance API. Header `X-Request-ID` được expose qua CORS (`Access-Control-Expose-Headers`).

#### Thành công đầy đủ (`HTTP 200`, `status: "complete"`)

Áp dụng cho cả sinh viên còn nợ (`SV001`), đã đóng đủ (`SV002`), và chưa có khoản thu (`SV005` với `items: [], total_remaining: 0`):

```json
{
  "request_id": "...",
  "status": "complete",
  "student": {
    "student_id": "SV001",
    "full_name": "Nguyễn Văn An",
    "class_name": "D24CNTT01",
    "major": "Công nghệ thông tin",
    "status": "active"
  },
  "finance": {
    "student_id": "SV001",
    "currency": "VND",
    "items": [ ... ],
    "total_remaining": 5000000
  },
  "errors": []
}
```

#### Kết quả một phần khi Finance lỗi (`HTTP 200`, `status: "partial"`)

Academic thành công nhưng Finance tắt / lỗi DB / quá thời gian / trả dữ liệu không hợp lệ. **Không bao giờ gán `total_remaining = 0`**, trả `finance: null` kèm mảng `errors`:

```json
{
  "request_id": "...",
  "status": "partial",
  "student": { "student_id": "SV001", "...": "..." },
  "finance": null,
  "errors": [
    {
      "source": "finance",
      "code": "UPSTREAM_UNAVAILABLE",
      "message": "Tạm thời không lấy được học phí"
    }
  ]
}
```

Mã lỗi trong `errors` của Finance: `UPSTREAM_UNAVAILABLE`, `UPSTREAM_TIMEOUT`, `UPSTREAM_INVALID_RESPONSE`.

#### Các mã lỗi dừng sớm (không gọi Finance)

| HTTP | `error.code` | Tình huống |
| :--- | :--- | :--- |
| `400` | `INVALID_STUDENT_ID` | Mã sinh viên sai định dạng `SV` + 3 chữ số |
| `404` | `STUDENT_NOT_FOUND` | Academic không có sinh viên (ví dụ `SV999`) |
| `404` | `ROUTE_NOT_FOUND` | Sai đường dẫn endpoint |
| `503` | `UPSTREAM_UNAVAILABLE` | Academic không kết nối được hoặc DB lỗi (`source: "academic"`) |
| `504` | `UPSTREAM_TIMEOUT` | Academic quá thời gian chờ (`source: "academic"`) |
| `502` | `UPSTREAM_INVALID_RESPONSE` | Academic trả JSON/cấu trúc không hợp lệ (`source: "academic"`) |
| `500` | `INTERNAL_ERROR` | Lỗi nội bộ không mong muốn |

## Kiểm thử

```bash
npm test                  # Unit tests (mock upstream servers, kiểm tra toàn bộ nhánh lỗi/timeout/CORS/config)
npm run test:integration  # Integration tests (gọi thật Academic :3001 + Finance :3002, gồm cả TC07 & TC08)
```

Import Postman Collection tại `postman/portal-api.postman_collection.json` để kiểm thử thủ công hoặc chạy Collection Runner.
