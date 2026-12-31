# Kiến trúc (task 0.4)

```mermaid
flowchart LR
  B["Trình duyệt<br/>Vite + TypeScript thuần"] -->|"/api, cookie phiên"| N["NestJS<br/>API công khai duy nhất"]
  N --> P[("PostgreSQL")]
  N -->|"HTTP nội bộ"| Y["Service pipeline Python"]
  N --> S[("Thư mục lưu file<br/>Docker volume")]
  Y --> S
```

| Phần | Chọn | Lý do |
|---|---|---|
| Frontend | Vite, TypeScript, không framework | Giữ nguyên CSS và DOM của bản HTML đã duyệt |
| Backend | NestJS 12, TypeScript | Cùng ngôn ngữ với frontend |
| CSDL | PostgreSQL 16, TypeORM, chỉ đổi schema bằng migration | Có khóa ngoại và JSON |
| Pipeline | Service Python riêng (FastAPI), không mở ra ngoài | Python có thư viện cho Excel, Word, PowerPoint, Parquet. Quy tắc làm sạch và phân tích chép đúng từ bản HTML |
| Phiên | Cookie HttpOnly, phiên lưu trong PostgreSQL | Khóa tài khoản có hiệu lực ngay, khác với JWT |
| Lưu file | Ổ đĩa của server, mỗi user một thư mục, tên file ngẫu nhiên | Đủ cho demo. Đổi sang S3 thì sửa `backend/src/storage` và `stored()` trong `pipeline/app/main.py` |

- Khi dev, Vite chuyển tiếp `/api` sang NestJS. Khi chạy bằng Docker, NestJS phục vụ luôn bản build của frontend (`FRONTEND_DIR`), nên trình duyệt chỉ thấy một địa chỉ và không cần CORS. Header bảo mật nằm ở `backend/src/core/security-headers.ts`: tải script, font hay ảnh từ nguồn mới thì phải thêm nguồn đó vào CSP.
- Pipeline không tự kiểm tra quyền. NestJS kiểm tra chủ sở hữu rồi mới gọi. Trong Docker, pipeline ở mạng riêng: chỉ backend gọi được và nó không ra được Internet.
- Job xếp hàng trong bộ nhớ của backend, nên chỉ chạy **một** tiến trình backend. Khởi động lại thì backend đọc các job dở dang từ CSDL và chạy tiếp.

## Lưu file (task 3.1 đến 3.5)

| Thư mục trong `storage` | Nội dung | Xóa khi nào |
|---|---|---|
| `incoming` | File đang kiểm tra | Ngay sau khi kiểm tra. File sót lại do rớt mạng: sau 1 giờ |
| `uploads/<user>` | File gốc | User xóa file hoặc xóa lịch sử, hoặc sau 30 ngày |
| `results/<user>` | Dữ liệu sạch của mỗi job, dạng Parquet | User xóa lịch sử, hoặc sau 30 ngày |
| `tickets/<user>` | Ảnh báo lỗi | Không tự xóa |

- Đổi số ngày bằng `FILE_RETENTION_DAYS`. Việc dọn chạy lúc khởi động và mỗi giờ một lần.
- Không có link tải công khai: tải báo cáo luôn cần đăng nhập đúng tài khoản. Quá hạn lưu thì API trả `410`.
- Giới hạn: 20 MB và 200.000 dòng mỗi file, 20 file và 300.000 dòng mỗi lần xử lý, 200 cột đầu tiên. Số nằm ở `backend/src/files/files.module.ts`, `backend/src/jobs/dto.ts`, `pipeline/app/reading.py`, `pipeline/app/main.py`.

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
- Xóa trong Lịch sử đúng lần xử lý đang mở thì bước 1 trở về trống, vì các file đó cũng bị xóa.

Số liệu của 3 file mẫu khớp bản HTML ở mọi chỉ số: 2.872 dòng thô, 2.717 dòng sạch, 36,34 tỷ. Các chỗ cố ý khác:

- Tắt luật điền mã KH thì mã trống không được đếm là một khách hàng. Bản HTML đếm là một.
- Ví dụ thay đổi ở bước 2 có đủ cột Ngày. Bản HTML chỉ xét 60 thay đổi đầu tiên nên có thể bỏ sót.
- File Excel có các sheet xếp cột khác thứ tự thì được ghép theo tên cột. Bản HTML ghép theo vị trí.
- Báo cáo do server tạo (HTML, Word, PowerPoint, PNG) thì biểu đồ vẽ lại bằng matplotlib, giữ nguyên màu và số liệu. PNG tải về là một file ZIP.
