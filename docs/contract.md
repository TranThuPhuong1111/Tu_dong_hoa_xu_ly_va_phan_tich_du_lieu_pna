# Tài liệu API

Mọi API dưới đây đã có, trừ đăng nhập bằng Google (1.6). Muốn đổi thì sửa file này trước rồi mới sửa code.

## 1. Quy ước chung

- Dấu ➕: API màn hình cần nhưng kế hoạch không ghi. Dấu ✅: quy tắc đã chốt ngày 31/12/2026.
- Mọi đường dẫn có tiền tố `/api`. JSON dùng `camelCase`. Thời gian là ISO 8601 UTC. Tiền là số nguyên VND. Id là UUID.
- Lỗi theo dạng mặc định của NestJS, `message` là câu tiếng Việt hiển thị thẳng cho người dùng:
  `{ "statusCode": 413, "message": "File vượt quá 20 MB.", "error": "Payload Too Large" }`

| Mã | Khi nào |
|---|---|
| 400 | Dữ liệu gửi lên sai |
| 401 | Chưa đăng nhập hoặc phiên hết hạn |
| 403 | Sai vai trò, hoặc yêu cầu thay đổi dữ liệu được gửi từ một trang web khác |
| 404 | Không tồn tại **hoặc thuộc về người khác** (không để lộ là có tồn tại) |
| 409 | Job chưa xử lý xong |
| 410 | File hoặc kết quả đã quá hạn lưu và bị xóa |
| 413 / 415 | File quá lớn / sai loại |
| 429 | Gọi quá nhiều, hoặc đang có 5 job chưa xong |
| 503 | Pipeline chưa sẵn sàng hoặc xử lý quá lâu |

## 2. Xác thực dùng chung (đã có, task 1.5)

Thay cho `get_current_user()` và `require_admin()` trong prompt gốc:

```ts
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';

@Controller('jobs')            // mặc định MỌI route đều cần đăng nhập, trừ route có @Public()
export class JobsController {
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.jobs.findOwned(id, user.id);   // WHERE id = ? AND owner_id = ?
  }
}
// Route admin: @Roles('admin')
// AuthUser = { id: string; email: string; name: string; role: 'user' | 'admin' }
```

- Mọi truy vấn trong `files`, `jobs`, `tickets` phải lọc theo `owner_id = user.id`, kể cả với admin.
- Chống CSRF được bật chung cho cả ứng dụng, route mới không phải làm gì thêm.
- Ghi nhật ký bằng `AuditService.log(user.id, action, { targetType, targetId, targetLabel })` cho: xử lý file (`job_create`), xóa lịch sử (`job_delete`), gửi báo lỗi (`ticket_create`). `AuditService` nằm ở `../audit/audit.module.js`, inject thẳng, không cần import module.
- Body của request khai báo bằng class DTO với `class-validator`, `message` viết tiếng Việt. Trường không khai báo bị bỏ.

## 3. CSDL

Xem [database.md](database.md). Admin đọc trực tiếp các cột sau, nên các API khác phải luôn điền đủ:
`files(owner_id, original_name, size_bytes, rows, created_at)`, `jobs(owner_id, status, raw_rows, clean_rows, exported_formats, created_at)`, `tickets`, `ticket_messages`.

Admin **không** đọc `jobs.summary_json`, `job_files.column_map`, `files.storage_key`.

## 4. API cho User

### Bước 1: Nhập dữ liệu

➕ `POST /files`, `multipart/form-data`, mỗi lần một file ở trường `file` → `201`

```json
{
  "id": "4b0e…",
  "name": "Sales_HCM_2026.xlsx",
  "sizeBytes": 84213,
  "kind": "xls",
  "format": "Excel · 1 sheet",
  "rows": 1333,
  "junkRows": 3,
  "header": ["Order ID", "Order Date", "Product", "Category", "Qty", "Unit Price", "Customer", "Channel"],
  "preview": [["SG00000", "03/14/2026", "iPhone 15", "Điện thoại", "1", "21,990,000", "KH0012", "Online"]],
  "columnMap": { "order_id": 0, "date": 1, "product": 2, "category": 3, "quantity": 4, "unit_price": 5, "customer_id": 6, "channel": 7 },
  "branch": "TP.HCM"
}
```

- `kind`: `csv` hoặc `xls`. `preview`: tối đa 12 dòng, giá trị thô dạng chuỗi.
- `columnMap`: tên cột chuẩn → vị trí cột trong `header`. Bắt buộc có `order_id`, `date`, `product`, `quantity`, `unit_price`.

Kiểm tra file tải lên (task 5.2, TC-11, TC-12). Từ chối thì không lưu file:

| Trường hợp | Mã | `message` |
|---|---|---|
| Lớn hơn 20 MB (20 × 1024 × 1024 byte) | 413 | File vượt quá 20 MB. |
| `.xlsx` có tổng dung lượng sau giải nén trên 200 MB (zip bomb) | 413 | File quá lớn sau khi giải nén. |
| Đuôi khác `.csv`, `.txt`, `.xlsx`, `.xls`, kể cả `.xlsm` | 415 | Chỉ nhận file .csv, .txt, .xlsx, .xls. |
| Một file trên 200.000 dòng, hoặc các file trong một job cộng lại trên 300.000 dòng | 413 | File có quá nhiều dòng. Tối đa 200.000 dòng. |
| File trống | 400 | File không có dữ liệu. |
| Có macro | 415 | File có macro. Hãy lưu lại dạng .xlsx rồi tải lên. |
| Nội dung không khớp với đuôi file | 415 | Nội dung file không đúng định dạng {đuôi}. |

- NestJS chặn quá 20 MB ngay trong lúc nhận file, không đợi nhận xong. Các mục còn lại do pipeline kiểm tra trước khi đọc nội dung.
- Không dựa vào MIME do trình duyệt gửi: MIME giả được, và Windows thường gửi `.csv` là `application/vnd.ms-excel`. Xem nội dung thật:
  - `.xlsx`: là file ZIP có `xl/workbook.xml`. Có macro khi trong ZIP có tên chứa `vbaProject` hoặc thư mục `xl/macrosheets/`, không phân biệt hoa thường.
  - `.xls`: bắt đầu bằng byte `D0 CF 11 E0 A1 B1 1A E1`. Có macro khi chứa chuỗi `_VBA_PROJECT` mã hóa UTF-16LE.
  - `.csv`, `.txt`: không có byte `00`, trừ file UTF-16 (bắt đầu bằng `FF FE` hoặc `FE FF`).

➕ `DELETE /files/{id}` → `204`, xóa nội dung khỏi ổ đĩa ngay. File đã dùng trong một job thì giữ lại tên và dung lượng cho lịch sử.

File tải lên và kết quả tự xóa sau `FILE_RETENTION_DAYS` ngày (mặc định 30). Lịch sử vẫn còn, nhưng xem hay tải lại thì nhận `410`.

### Bước 2: Làm sạch

`POST /jobs` → `202 { "id": "9c1f…", "status": "queued" }`

```json
{
  "files": [{ "fileId": "4b0e…", "branch": "TP.HCM", "columnMap": { "order_id": 0, "date": 1, "product": 2, "quantity": 4, "unit_price": 5 } }],
  "rules": { "vmap": true, "missing": true, "fill": true, "nonpos": true, "dedupe": true, "outlier": true }
}
```

Mỗi job tối đa 20 file, mỗi người tối đa 5 job đang chờ hoặc đang chạy. Server chạy cùng lúc 2 job, mỗi job tối đa 4 phút. Khởi động lại server thì job dở dang tự chạy lại. Luật `trim` luôn bật nên không gửi. Dòng có ngày không đọc được luôn bị loại, đếm ở `baddate`.

➕ `PATCH /jobs/{id}` với `{ "rules": { … } }` → `202`, chạy lại khi người dùng bật/tắt luật. `409` nếu job đang chạy, `410` nếu file đã bị xóa (kết quả cũ giữ nguyên)

✅ API chuyển `status` khỏi `done` **trước khi** trả `202`. Nhờ vậy lần `GET /jobs/{id}` ngay sau đó không đọc nhầm kết quả cũ.

`GET /jobs/{id}` → frontend hỏi lại mỗi giây cho tới khi `status` là `done` hoặc `error`

```json
{
  "id": "9c1f…",
  "status": "done",
  "errorMessage": null,
  "createdAt": "2027-01-02T03:04:05Z",
  "files": [{ "id": "4b0e…", "name": "Sales_HCM_2026.xlsx", "branch": "TP.HCM" }],
  "rules": { "vmap": true, "missing": true, "fill": true, "nonpos": true, "dedupe": true, "outlier": true },
  "rawRows": 2870,
  "cleanRows": 2693,
  "ruleCounts": { "trim": 1210, "vmap": 1904, "missing": 61, "fill": 80, "nonpos": 30, "dedupe": 86, "outlier": 1, "baddate": 0 },
  "diffs": [{ "column": "date", "before": "03/14/2026", "after": "14/03/2026", "file": "Sales_HCM_2026.xlsx" }]
}
```

`diffs`: tối đa 2 ví dụ cho mỗi cột `date`, `unit_price`, `channel`, `category`, `customer_id`. Các số trong `ruleCounts` chỉ minh họa. Khi job chưa xong thì `rawRows`, `cleanRows`, `ruleCounts` là `null` và `diffs` là `[]`.

➕ `GET /jobs/{id}/rows?q=&limit=60` → bảng "Dữ liệu sạch", `q` tìm theo mã đơn, sản phẩm, mã KH, không phân biệt dấu. `limit` tối đa 200

```json
{
  "total": 2693,
  "rows": [{ "date": "2026-03-14", "order_id": "SG00000", "branch": "TP.HCM", "product": "iPhone 15", "category": "Điện thoại", "quantity": 1, "unit_price": 21990000, "revenue": 21990000, "customer_id": "KH0012", "channel": "Online", "source": "Sales_HCM_2026.xlsx", "outlier": false }]
}
```

`quantity` và `unit_price` là `null` khi ô không đọc được và luật `missing` đang tắt.

### Bước 3: Phân tích

`GET /jobs/{id}/analysis?from=2026-10&branch=&category=&channel=` (mọi bộ lọc đều tùy chọn, dòng ngoại lai không được tính)

```json
{
  "rows": 2692,
  "fileCount": 3,
  "outliersExcluded": true,
  "filterOptions": { "months": ["2026-01", "2026-02"], "branches": ["Đà Nẵng", "Hà Nội", "TP.HCM"], "categories": ["Laptop"], "channels": ["Online", "Tại cửa hàng"] },
  "kpi": { "revenue": 27880000000, "orders": 2600, "units": 4100, "averageOrder": 10723077, "customers": 180, "top20Share": 41.2 },
  "months": ["2026-01", "2026-02"],
  "revenueByMonth": [{ "branch": "Hà Nội", "values": [812000000, 790000000] }],
  "revenueByCategory": [{ "name": "Laptop", "revenue": 12100000000 }],
  "topProducts": [{ "name": "MacBook Air M3", "revenue": 5400000000 }],
  "channelsByBranch": [{ "branch": "Hà Nội", "values": { "Online": 4100000000, "Tại cửa hàng": 3900000000 } }],
  "insights": ["**TP.HCM** dẫn đầu với 46,1% doanh thu."]
}
```

- `filterOptions` tính trên toàn bộ dữ liệu sạch, không đổi theo bộ lọc. `topProducts` tối đa 8.
- `insights` là văn bản thuần, chỉ dùng `**…**` để in đậm, không chứa HTML. Tên lấy từ file của người dùng nên frontend sẽ escape.

### Xuất báo cáo

`GET /jobs/{id}/export?format=xlsx|csv|json|html|docx|pptx|parquet|png|zip` → nội dung file, có `Content-Disposition`

| Tham số | Giá trị |
|---|---|
| `scope` | `filtered` (mặc định, kèm `from`, `branch`, `category`, `channel`) hoặc `all` |
| `name` | Tên file, mặc định `bao_cao_doanh_thu`. Ký tự không dùng được trong tên file đổi thành `_` |
| `sep`, `bom` | Chỉ cho CSV: `,` hoặc `;`, và `1` hoặc `0` |
| `as` | Chỉ cho `format=json` khi frontend dựng file SQL: gửi `as=sql` để lịch sử ghi SQL, không ghi JSON |

- Giao diện còn có PDF, SQL, Markdown, SVG. Frontend tự tạo các loại này, dữ liệu lấy từ `format=json` và `analysis`.
- ✅ `format=json` trả `{ "rows": [...] }`, mỗi dòng có đủ các trường như `GET /jobs/{id}/rows`.
- ✅ `format=png` trả một file ZIP chứa 4 ảnh biểu đồ.
- ✅ Số liệu tổng hợp (chỉ số, biểu đồ, nhận định) luôn bỏ dòng ngoại lai, kể cả khi `scope=all`. Tắt luật `outlier` thì không dòng nào bị gắn cờ, nên không có gì để bỏ.
- Bảng dữ liệu theo bản HTML: `filtered` không có dòng ngoại lai, `all` giữ các dòng đó và gắn cờ `outlier`.
- ➕ `POST /jobs/{id}/exports` với `{ "formats": ["pdf", "sql"] }` → `204`, ghi thêm vào `exported_formats`. Chỉ nhận `pdf`, `sql`, `md`, `svg`. Các định dạng tải qua `GET …/export` thì server tự ghi.

Chống Formula Injection (task 5.3, TC-16). Chỉ xử lý lúc xuất, dữ liệu trong CSDL giữ nguyên:

| Định dạng | Quy tắc |
|---|---|
| CSV | Ô chữ và tên cột bắt đầu bằng `=`, `+`, `-`, `@`, tab hoặc xuống dòng (bỏ qua dấu cách ở đầu) thì thêm `'` phía trước. Ô số giữ nguyên, `-1` vẫn là số |
| Excel | Ghi ô ở dạng chữ, không thêm `'`. openpyxl mặc định biến ô bắt đầu bằng `=` thành công thức, nên phải đổi `cell.data_type` từ `f` sang `s` |
| Word, PowerPoint | Biểu đồ là ảnh, vì biểu đồ gốc của PowerPoint có một file Excel ẩn bên trong |
| ZIP | File bên trong theo quy tắc của định dạng đó |
| HTML | Escape HTML |
| JSON, Parquet | Giữ nguyên |

### Lịch sử

`GET /me/jobs?q=` → mới nhất trước

```json
[{ "id": "9c1f…", "createdAt": "2027-01-02T03:04:05Z", "files": ["Sales_HCM_2026.xlsx"], "rawRows": 1333, "cleanRows": 1270, "revenue": 13200000000, "exportedFormats": ["xlsx", "html"], "status": "done" }]
```

`q` tìm theo tên file, không phân biệt dấu.

➕ `DELETE /jobs/{id}` → `204`, xóa cả kết quả và các file đã tải lên, trừ file mà job khác còn dùng

### Báo lỗi

`POST /tickets`, `multipart/form-data`: `type`, `title` (tối đa 120 ký tự), `body` (tối đa 5000 ký tự), `context` (có thể trống), `attachment` (ảnh PNG, JPEG hoặc WebP, tối đa 5 MB, tùy chọn; không nhận SVG vì SVG chạy được mã) → `201`, trả một phần tử như dưới đây

`GET /tickets` → báo lỗi của chính mình, mới nhất trước

```json
[{
  "id": "77aa…", "number": 100, "type": "file", "title": "File Excel có 3 sheet chỉ đọc được 2",
  "status": "in_progress", "context": "Bước 1 · Edge 131 · ton_kho_12.xlsx", "hasAttachment": false, "hasUnreadReply": true,
  "createdAt": "2027-01-02T03:04:05Z",
  "messages": [
    { "author": "Lê Hoàng Nam", "fromAdmin": false, "body": "Sheet thứ 3 không thấy.", "createdAt": "2027-01-02T03:04:05Z" },
    { "author": "Ngô Quang Minh", "fromAdmin": true, "body": "Mình đang kiểm tra.", "createdAt": "2027-01-02T05:00:00Z" }
  ]
}]
```

- ➕ `POST /tickets/{id}/seen` → `204`, đặt `has_unread_reply = false`.
- ➕ `GET /tickets/{id}/attachment` → ảnh. Chủ báo lỗi và admin xem được.

## 5. API đăng nhập và quản trị

| API | Ghi chú |
|---|---|
| `GET /health` | Đã có |
| `POST /auth/register` | `{ name, email, password }` → `201` User và đăng nhập luôn. `409` nếu trùng email, `400` nếu mật khẩu ngắn hơn 8 ký tự hoặc quá dễ đoán, `429` khi một IP gọi quá 20 lần trong 1 giờ |
| `POST /auth/login` | `{ identifier, password, remember }` → User. `401` sai thông tin, `403` tài khoản bị admin khóa, `429` khi cùng một địa chỉ IP nhập sai 5 lần liên tiếp cho cùng một tài khoản: chờ 15 phút, kể cả khi lần sau nhập đúng. Người dùng ở IP khác không bị ảnh hưởng. Email không tồn tại cũng bị giới hạn y như vậy |
| `POST /auth/logout` | `204` |
| `GET /auth/me` | User, `401` nếu chưa đăng nhập |
| `GET /auth/google`, `/auth/google/callback` | Chuyển hướng trình duyệt |
| `POST /auth/forgot-password` | `{ email }` → `204` dù email có tồn tại hay không, `400` nếu sai định dạng. Email gửi ngầm, mỗi tài khoản tối đa một link mỗi phút, tài khoản bị khóa không nhận link. `429` khi một IP gọi quá 10 lần trong 1 giờ |
| `POST /auth/reset-password` | `{ token, password }` → `204`. `400` nếu link đã dùng hoặc quá 15 phút, hoặc mật khẩu quá dễ đoán (link vẫn dùng lại được). Đổi xong thì mọi phiên và link cũ của tài khoản hết hiệu lực, khóa tạm được gỡ. Link có dạng `/?reset=<token>` |

User là `{ "id": "…", "email": "lan@demo.vn", "name": "Nguyễn Thị Lan", "role": "user" }`.

### Quản trị

Chỉ admin gọi được, user nhận `403`. Danh sách trả hết một lần, giao diện tự lọc và tìm. Ngày và tháng tính theo giờ Việt Nam.

`GET /admin/stats` (`users`, `lockedUsers`, `activeUsers` chỉ đếm vai trò user, `activeUsers` là đăng nhập trong 7 ngày)

```json
{
  "users": 8, "lockedUsers": 1, "activeUsers": 5,
  "jobs": 24, "rows": 48210,
  "openTickets": 3, "newTickets": 2,
  "jobsByDay": [{ "date": "2027-01-02", "count": 4 }],
  "usersByMonth": [{ "month": "2027-01", "count": 2 }],
  "recentTickets": []
}
```

`jobsByDay` luôn đủ 14 ngày, `usersByMonth` đủ 6 tháng, cũ trước, ngày trống là `0`. `recentTickets`: tối đa 4 báo lỗi chưa giải quyết, cùng dạng với `GET /admin/tickets`.

`GET /admin/users`

```json
[{ "id": "…", "email": "lan@demo.vn", "name": "Nguyễn Thị Lan", "role": "user", "status": "active", "provider": "password", "createdAt": "2026-10-02T03:00:00Z", "lastLoginAt": null, "jobCount": 6 }]
```

`PATCH /admin/users/{id}` với `{ "status": "locked" }` hoặc `{ "role": "admin" }` → user sau khi đổi. Khóa thì xóa luôn các phiên của tài khoản đó. `400` nếu admin tự khóa hoặc tự đổi vai trò của mình, hoặc nếu kết quả là một admin đang bị khóa (phải gỡ quyền admin hoặc mở khóa trước).

`GET /admin/files` → các lần xử lý của user, chỉ có metadata, `sizeBytes` là tổng các file

```json
[{ "id": "9c1f…", "createdAt": "2027-01-02T03:04:05Z", "user": { "id": "…", "name": "Nguyễn Thị Lan", "email": "lan@demo.vn" }, "files": ["Sales_HCM_2026.xlsx"], "sizeBytes": 84213, "rawRows": 1333, "cleanRows": 1270, "exportedFormats": ["xlsx"], "status": "done" }]
```

`GET /admin/tickets` → như `GET /tickets`, của mọi user, thêm `"user": { "name": "…", "email": "…" }`

`PATCH /admin/tickets/{id}` với `{ "status": "resolved", "reply": "…" }`, có ít nhất một trường, `reply` tối đa 5000 ký tự → báo lỗi sau khi đổi. Có `reply` thì thêm một dòng vào `ticket_messages`, đặt `has_unread_reply = true` và cập nhật `updated_at`. Trả lời một báo lỗi `new` mà không gửi `status` thì báo lỗi chuyển sang `in_progress`.

`GET /admin/audit-logs` → 200 dòng mới nhất, `actor` là `null` nếu chưa đăng nhập

```json
[{ "id": "812", "createdAt": "2027-01-02T03:04:05Z", "actor": "Ngô Quang Minh", "action": "user_lock", "target": "nam@demo.vn" }]
```
