# Tự động hóa xử lý và phân tích dữ liệu

Web app cho người dùng tải CSV/Excel lên, tự làm sạch, phân tích và xuất báo cáo. Tên hiển thị là tên trên, "DataFlow" chỉ là tên nội bộ.

## Vai trò và phạm vi
Claude làm phần của **Phụ trách A**. Phụ trách A duyệt mọi thứ.
- **Phụ trách A:** module 0 (cả 0.5 CSDL), 1 Đăng nhập, UI của module 2 (2.1–2.4, 2.9, 2.11, 2.12), 4 Admin (UI và API), 5 Bảo mật, 7.1, 7.3.
- **Phụ trách B, không làm thay, không sửa hay xóa file của họ:** 2.5–2.8, 2.10, module 3, module 6, 7.2. Bị chặn thì dùng mock và ghi vào báo cáo.
- **Không làm doanh thu:** chỉ có thẻ "Tính năng tương lai" ở Tổng quan của Admin.
- Hạn: xong xây dựng 03/01/2027, xong bảo mật và bàn giao 08/01/2027.

## Tài liệu gốc
- Giao diện: `docs/input/DataFlow_demo_partner.html`. Không tự đổi bố cục, màu, nhãn.
- Kế hoạch: Google Sheet của Phụ trách A là bản mới nhất, `docs/input/*.xlsx` là v1. Không sửa.
- `docs/contract.md` (API, xác thực với Phụ trách B), `docs/database.md`, `docs/architecture.md`.

## Khác với HTML, đã báo Phụ trách A
- Bỏ hoàn toàn "Luồng hoạt động" (menu, màn hình, sơ đồ). Thay tên DataFlow bằng tên dự án.
- Bỏ các câu nói dữ liệu chỉ xử lý trên máy người dùng, vì file được gửi lên server.
- Admin không thấy doanh thu của user, có thêm cột dung lượng.
- Thêm màn Đặt lại mật khẩu, nút đổi vai trò, ô đính kèm ảnh báo lỗi.

## Hợp đồng với Phụ trách B
- NestJS là API công khai duy nhất. Pipeline Python là service nội bộ.
- Mọi route cần đăng nhập trừ `@Public()`. Admin dùng `@Roles('admin')`. Lấy user bằng `@CurrentUser()`.
- Mọi API của user lọc `owner_id = user.id`, của người khác thì trả 404.
- Đổi API thì sửa `docs/contract.md` trước. Mock phải đúng hình dạng trong đó.

## Quy tắc
1. Làm theo pha. Xong một pha thì **dừng**, báo cáo theo mẫu, chờ Phụ trách A duyệt.
2. Không thêm tính năng ngoài kế hoạch. Ý tưởng ghi vào mục "Đề xuất" của báo cáo.
3. Bí mật chỉ nằm trong `.env`. `.env.example` không có giá trị thật.
4. Commit nhỏ, có ID task: `feat(auth): 1.4 login/logout API`. **Không push, merge, xóa nhánh** khi Phụ trách A chưa đồng ý.
5. Nhánh: `phuongtt/main` là nhánh chung, mỗi phần một nhánh `phuongtt/auth`, `phuongtt/user-ui`, `phuongtt/admin`, `phuongtt/security`, `phuongtt/deploy`.
6. Mỗi API có ít nhất 1 test thành công và 1 test bị từ chối. Chạy test trước khi báo xong. Ca của Phụ trách A: TC-01–08, TC-19–22.
7. Admin chỉ xem metadata file. Không có API nào trả nội dung file của user cho admin.
8. Giao diện và thông báo lỗi bằng tiếng Việt. Code và tên biến bằng tiếng Anh.
9. Hỏi trước khi thêm thư viện hoặc xóa file. Phụ trách A dùng Windows: lệnh trong tài liệu viết cho PowerShell, npm script chạy được trên Windows.

## Mẫu báo cáo sau mỗi pha
PHA/ngày · Task đã xong · Cách chạy thử · Test (pass/tổng, lệnh) · Lệch so với HTML · Đang chờ Phụ trách B · Rủi ro/việc dở · Đề xuất · Cần Phụ trách A quyết

## Lệnh
- `backend/`: `npm run start:dev`, `npm run build`, `npm run lint`, `npm test`, `npm run migration:run`
- `frontend/`: `npm run dev`, `npm run build`
- Test cần PostgreSQL và `TEST_DATABASE_URL` trỏ tới database `*_test` (bị xóa sạch mỗi lần chạy).
- Backend là ESM: import nội bộ phải có đuôi `.js`.
