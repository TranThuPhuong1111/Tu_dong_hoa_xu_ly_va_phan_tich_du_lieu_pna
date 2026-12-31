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

- Khi dev, Vite chuyển tiếp `/api` sang NestJS. Khi chạy bằng Docker, NestJS phục vụ luôn bản build của frontend (`FRONTEND_DIR`), nên trình duyệt chỉ thấy một địa chỉ và không cần CORS. Header bảo mật nằm ở `backend/src/core/security-headers.ts`: tải script, font hay ảnh từ nguồn mới thì phải thêm nguồn đó vào CSP.
- Pipeline không tự kiểm tra quyền. NestJS kiểm tra chủ sở hữu rồi mới gọi.

## Các điểm giao diện khác bản HTML

- Bỏ "Luồng hoạt động" (menu, màn hình, sơ đồ). Thay tên DataFlow bằng "Tự động hóa xử lý và phân tích dữ liệu".
- Bỏ các câu nói dữ liệu chỉ xử lý trên máy người dùng, vì file được gửi lên server. Ô kéo thả ghi "Quản trị viên không xem được nội dung file". Khi chạy mock, thanh bên ghi "Dữ liệu giả (mock)".
- Ô "Tài khoản demo" ở màn Đăng nhập chỉ hiện khi chạy mock (`VITE_USE_MOCK=true`). Tài khoản thật nằm trong CSDL.
- Ngăn Xuất báo cáo bỏ ghi chú về prototype Python, vì mọi định dạng đều tải được từ server.
- "Tải lại báo cáo" trong Lịch sử mở ngăn Xuất báo cáo cho lần xử lý đó, luôn xuất toàn bộ dữ liệu sạch.
- Xuất "Toàn bộ dữ liệu sạch": số liệu tổng hợp trong báo cáo vẫn bỏ dòng ngoại lai (bản HTML tính cả các dòng đó).
- Admin không thấy doanh thu của user, có thêm cột dung lượng. Đổi vai trò phải xác nhận, admin không tự đổi vai trò của mình.
- Mật khẩu tối thiểu 8 ký tự, bản HTML ghi 6.
- Không nhận file `.xlsm` vì có thể chứa macro. Thông báo bỏ qua file ghi rõ các đuôi được nhận.
- Thêm màn Đặt lại mật khẩu, nút đổi vai trò, ô đính kèm ảnh báo lỗi.
