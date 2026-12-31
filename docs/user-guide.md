# Hướng dẫn sử dụng

## Cho người dùng

### 1. Đăng ký và đăng nhập

Nhập họ tên, email và mật khẩu từ 8 ký tự. Quên mật khẩu thì bấm **Quên mật khẩu?**, link trong email dùng được một lần, trong 15 phút. Nhập sai mật khẩu 5 lần liên tiếp thì phải chờ 15 phút.

### 2. Nhập dữ liệu

Kéo thả file vào ô bên trái, hoặc bấm **thử dữ liệu mẫu** để xem trước.

| Quy định | Giới hạn |
|---|---|
| Loại file | `.csv`, `.txt`, `.xlsx`, `.xls`. File `.xlsm` hoặc có macro: mở bằng Excel, chọn **Lưu dưới dạng** `.xlsx` |
| Dung lượng | 20 MB mỗi file |
| Số dòng | 200.000 dòng mỗi file, 300.000 dòng và 20 file mỗi lần xử lý |
| Cột bắt buộc | Mã đơn, Ngày, Sản phẩm, Số lượng, Đơn giá |

Web tự nhận ra bảng mã, dấu phân cách, dòng tiêu đề và ghép các sheet. Cột nào nhận sai thì chọn lại ở đầu bảng xem trước. Kiểm tra cả ô **Chi nhánh** của từng file, vì tên này dùng trong mọi biểu đồ.

### 3. Làm sạch

Bật hoặc tắt từng luật, số liệu tính lại ngay. Dòng có ngày không đọc được luôn bị loại. Dòng ngoại lai (số lượng cao bất thường) vẫn nằm trong dữ liệu sạch nhưng không tính vào phân tích.

### 4. Phân tích và xuất báo cáo

Lọc theo thời gian, chi nhánh, danh mục, kênh. Bấm **Xuất báo cáo**, chọn một hoặc nhiều định dạng:

- **Dữ liệu:** Excel, CSV, JSON, SQL, Parquet.
- **Báo cáo:** HTML, PDF, Markdown, Word, PowerPoint. PDF mở cửa sổ in, chọn **Lưu dưới dạng PDF**.
- **Hình ảnh:** PNG, SVG, hoặc ZIP gồm nhiều loại.

CSV mở bằng Excel bị dính vào một cột thì xuất lại với dấu phân cách `;`. Ô bắt đầu bằng `=`, `+`, `-`, `@` có thêm dấu `'` ở đầu trong file CSV: đây là để Excel không chạy nó như công thức.

### 5. Lịch sử

Xem lại các lần xử lý và tải lại báo cáo. File gốc và kết quả tự xóa sau 30 ngày, sau đó lịch sử vẫn còn nhưng không tải lại được. Bấm **Xóa** thì xóa ngay cả file gốc lẫn kết quả.

### 6. Báo lỗi & hỗ trợ

Mô tả lỗi, đính kèm ảnh PNG, JPEG hoặc WebP tối đa 5 MB nếu cần. Có phản hồi thì số màu đỏ hiện ở menu. Admin đọc được nội dung báo lỗi và ảnh, nhưng không xem được file dữ liệu của bạn.

## Cho quản trị viên

| Màn | Làm gì |
|---|---|
| Tổng quan | Số người dùng, số lần xử lý, báo lỗi đang mở |
| Người dùng | Khóa, mở khóa, đổi vai trò. Khóa thì người đó bị đăng xuất ngay. Không tự khóa hay đổi vai trò của mình được |
| File đã xử lý | Tên, dung lượng, số dòng, ngày. Không xem được nội dung file và doanh thu |
| Báo lỗi | Trả lời và đổi trạng thái |
| Nhật ký hoạt động | 200 hoạt động gần nhất |

Tạo tài khoản admin đầu tiên, sao lưu và khôi phục: xem [README](../README.md).
