# Cơ sở dữ liệu (task 0.5)

Nguồn chính xác là migration `backend/src/database/migrations/`. Không sửa migration đã được gộp, hãy tạo migration mới.

```mermaid
erDiagram
  users ||--o{ sessions : ""
  users ||--o{ password_reset_tokens : ""
  users ||--o{ files : ""
  users ||--o{ jobs : ""
  users ||--o{ tickets : ""
  users |o--o{ audit_logs : ""
  jobs ||--o{ job_files : ""
  files ||--o{ job_files : ""
  tickets ||--o{ ticket_messages : ""
  users |o--o{ ticket_messages : ""
```

| Bảng | Module ghi | Ghi chú |
|---|---|---|
| `users` | `auth`, `admin` | Email không phân biệt hoa thường. `password_hash` trống nếu chỉ dùng Google. `status = 'locked'` là do admin khóa, khác với khóa tạm ở `login_attempts` |
| `sessions` | `auth` | Chỉ lưu hash của token trong cookie |
| `login_attempts` | `auth` | Số lần nhập sai liên tiếp theo cặp tài khoản và IP (5.4). `account_hash` là hash vì người dùng có thể gõ nhầm mật khẩu vào ô email. Dòng hết hạn được dọn khi có người đăng nhập |
| `rate_limits` | `auth` | Số lần một IP gọi `/auth/register` và `/auth/forgot-password` trong một giờ. Dòng hết hạn được dọn khi có lượt gọi mới |
| `password_reset_tokens` | `auth` | Chỉ lưu hash. `used_at` để link chỉ dùng được một lần |
| `audit_logs` | Mọi module, qua `AuditService` | Xóa user thì dòng nhật ký vẫn còn, `actor_id` về NULL |
| `files` | `files`, `storage` | `deleted_at` có giá trị nghĩa là nội dung đã xóa khỏi ổ đĩa, metadata vẫn giữ |
| `jobs` | `jobs` | `summary_json` chứa số lần áp dụng luật, ví dụ thay đổi và doanh thu, admin không bao giờ đọc cột này |
| `job_files` | `jobs` | Thay cho `jobs.file_ids`: mỗi file trong job có chi nhánh và cách gán cột riêng |
| `tickets` | `tickets` tạo, `admin` đổi trạng thái | `number` hiển thị thành mã `T100`, `T101` |
| `ticket_messages` | `tickets`, `admin` | Thay cho `tickets.admin_reply`: màn hình có nhiều lượt trao đổi |

Các giá trị cố định và nhãn trên giao diện:

| Cột | Giá trị → nhãn |
|---|---|
| `users.status` | `active` → Hoạt động, `locked` → Đã khóa |
| `jobs.status` | `queued` → Đang chờ, `running` → Đang xử lý, `done` → Hoàn tất, `error` → Lỗi |
| `tickets.status` | `new` → Mới, `in_progress` → Đang xử lý, `resolved` → Đã giải quyết |
| `tickets.type` | `file` → Lỗi đọc / xử lý file, `export` → Lỗi xuất báo cáo, `ui` → Lỗi giao diện, `suggestion` → Góp ý tính năng, `other` → Khác |
| `audit_logs.action` | `register` → Đăng ký tài khoản, `login` → Đăng nhập, `logout` → Đăng xuất, `password_reset` → Đặt lại mật khẩu, `login_blocked` → Tạm khóa đăng nhập, `access_denied` → Bị từ chối truy cập, `job_create` → Xử lý file, `job_delete` → Xóa lịch sử, `ticket_create` → Gửi báo lỗi, `user_lock` → Khóa tài khoản, `user_unlock` → Mở khóa tài khoản, `user_role` → Đổi vai trò, `ticket_status` → Đổi trạng thái báo lỗi, `ticket_reply` → Phản hồi báo lỗi |
