# Kiến trúc (task 0.4)

```mermaid
flowchart LR
  B["Trình duyệt<br/>Vite + TypeScript thuần"] -->|"/api, cookie phiên"| N["NestJS<br/>API công khai duy nhất"]
  N --> P[("PostgreSQL")]
  N -->|"HTTP nội bộ"| Y["Service pipeline Python<br/>bọc src/dap"]
  N --> S[("Thư mục lưu file<br/>Docker volume")]
  Y --> S
```

| Phần | Chọn | Lý do | Phụ trách |
|---|---|---|---|
| Frontend | Vite, TypeScript, không framework | Giữ nguyên CSS và DOM của bản HTML đã duyệt | Phụ trách A |
| Backend | NestJS 12, TypeScript | Phụ trách A chọn | Phụ trách A: `auth`, `users`, `admin`, `core`. Phụ trách B: `files`, `jobs`, `tickets` |
| CSDL | PostgreSQL 16, TypeORM, chỉ đổi schema bằng migration | Phụ trách A chọn | Phụ trách A (0.5), Phụ trách B xác nhận |
| Pipeline | Service Python riêng, không mở ra ngoài | Dùng lại `src/dap` và 14 test đã pass | Phụ trách B |
| Phiên | Cookie HttpOnly, phiên lưu trong PostgreSQL | Khóa tài khoản có hiệu lực ngay, khác với JWT | Phụ trách A |
| Lưu file | Ổ đĩa của server, bọc qua một lớp riêng để đổi sang S3 sau này | Đủ cho demo | Phụ trách B |

- Khi dev, Vite chuyển tiếp `/api` sang NestJS. Khi demo, NestJS phục vụ luôn bản build của frontend, nên trình duyệt chỉ thấy một địa chỉ và không cần CORS.
- Pipeline không tự kiểm tra quyền. NestJS kiểm tra chủ sở hữu rồi mới gọi.
