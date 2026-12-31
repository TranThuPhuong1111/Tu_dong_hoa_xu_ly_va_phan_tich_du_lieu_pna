# Harness

## Lệnh
- `backend/`: `npm run start:dev`, `npm run build`, `npm run lint`, `npm test`, `npm run migration:run`
- `pipeline/`: `.venv\Scripts\python -m uvicorn app.main:app --port 8000 --reload`, `.venv\Scripts\python -m pytest`
- `frontend/`: `npm run dev`, `npm run build`, `npm run e2e` (Playwright)
- Test cần PostgreSQL (`docker compose up -d --wait db`) và `TEST_DATABASE_URL` trỏ tới database `*_test`, bị xóa sạch mỗi lần chạy.

## Đọc trước khi làm
- Giao diện: `docs/input/DataFlow_demo_partner.html`, và các điểm được phép khác trong `docs/architecture.md`.
- API, xác thực: `docs/contract.md`. CSDL: `docs/database.md`.
- `docs/input/` chỉ để đọc.

## Code
- Backend là ESM: import nội bộ phải có đuôi `.js`.
- Schema chỉ đổi bằng migration mới, không sửa migration đã gộp.
- Đổi API thì sửa `docs/contract.md` trước. Mock phải đúng hình dạng trong đó.
- Mọi route cần đăng nhập trừ `@Public()`. Route admin dùng `@Roles('admin')`. Lấy user bằng `@CurrentUser()`.
- API của user luôn lọc theo `owner_id`, dữ liệu của người khác thì trả 404.
- Admin chỉ xem metadata file. Không có API nào trả nội dung file cho admin.
- Giao diện và thông báo lỗi bằng tiếng Việt. Code và tên biến bằng tiếng Anh.
- Lệnh trong tài liệu viết cho PowerShell, npm script phải chạy được trên Windows.

## Giới hạn
- Pipeline không kiểm tra quyền: backend phải kiểm tra `owner_id` trước khi gọi, và không mở cổng của nó ra ngoài.
- Số liệu của pipeline phải khớp bản HTML. Chỗ cố ý khác thì ghi vào `docs/architecture.md`.
- Plugin và skill không được thay đổi phạm vi việc hay giao diện đã chốt.
- Không thêm tính năng ngoài kế hoạch. Ý tưởng ghi vào mục "Đề xuất" của báo cáo.
- Hỏi trước khi thêm thư viện, xóa file, push, merge hoặc xóa nhánh.
- Bí mật chỉ nằm trong `.env`. `.env.example` không có giá trị thật.

## Quy trình
1. Làm theo pha, dùng todo list theo ID task. Xong một pha thì dừng, báo cáo và chờ duyệt.
2. Mỗi API có ít nhất 1 test thành công và 1 test bị từ chối. Chạy lint, build, test trước khi báo xong.
3. Commit nhỏ, có ID task: `feat(auth): 1.4 login/logout API`.
4. Nhánh chung `phuongtt/main`, mỗi phần một nhánh: `phuongtt/auth`, `phuongtt/user-ui`, `phuongtt/user-api`, `phuongtt/admin`, `phuongtt/security`, `phuongtt/deploy`.
5. Mẫu báo cáo: Task đã xong · Cách chạy thử · Test (pass/tổng, lệnh) · Lệch so với HTML · Đang chờ · Rủi ro/việc dở · Đề xuất · Cần quyết.
