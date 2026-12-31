# Tự động hóa xử lý và phân tích dữ liệu

Web app nhận file CSV/Excel, tự làm sạch, phân tích và xuất báo cáo. Có hai vai trò: User và Admin.

Tài liệu: [kiến trúc](docs/architecture.md) · [CSDL](docs/database.md) · [hợp đồng API](docs/contract.md) · [bảo mật](docs/security.md)

## Chạy cả web app bằng một lệnh

Chỉ cần Docker Desktop. Lần đầu, chép file cấu hình rồi đổi các giá trị `change_me`:

```powershell
Copy-Item .env.example .env
```

```powershell
docker compose up -d --build --wait
```

Mở http://localhost:3000. Lệnh này chạy CSDL, backend và giao diện, tự cập nhật CSDL. Lấy code mới thì chạy lại đúng lệnh đó.

- Dừng: `docker compose down`. Dữ liệu vẫn còn. Thêm `-v` thì xóa cả dữ liệu.
- Xem log, gồm link đặt lại mật khẩu khi chưa có SMTP: `docker compose logs app`.

## Chạy để sửa code (Windows, PowerShell)

Cần Node.js 22 trở lên và Docker Desktop. Nếu web app đang chạy bằng Docker thì tắt trước để nhường cổng 3000: `docker compose stop app`.

```powershell
Copy-Item .env.example .env      # rồi đổi các giá trị change_me
docker compose up -d --wait db

cd backend
npm ci
npm run migration:run
npm run start:dev                # http://localhost:3000/api/health
```

Mở cửa sổ PowerShell thứ hai:

```powershell
cd frontend
npm ci
npm run dev                      # http://localhost:5173
```

## Tạo tài khoản admin

Đăng ký một tài khoản trên giao diện, rồi đổi vai trò bằng lệnh sau (thay bằng email của bạn):

```powershell
docker compose exec db psql -U dataflow -d dataflow -c "UPDATE users SET role = 'admin' WHERE email = 'ban@vidu.vn'"
```

Tải lại trang để vào màn quản trị.

## Gửi email đặt lại mật khẩu

Ở máy dev (`NODE_ENV=development` trong `.env`), khi `SMTP_HOST` còn trống, backend in nội dung email, kèm link, ra cửa sổ lệnh đang chạy `npm run start:dev`. Ở mọi môi trường khác, thiếu cấu hình SMTP thì backend báo lỗi và không khởi động. Để gửi thật bằng Gmail:

1. Bật xác minh 2 bước cho tài khoản Google, rồi tạo [mật khẩu ứng dụng](https://myaccount.google.com/apppasswords).
2. Điền vào `.env`: `SMTP_HOST=smtp.gmail.com`, `SMTP_USER` là địa chỉ Gmail, `SMTP_PASS` là mật khẩu ứng dụng.
3. Chạy lại backend.

## Sao lưu và khôi phục CSDL

Chạy trong `backend`, khi container `db` đang bật:

```powershell
npm run db:backup                # tạo file trong thư mục backups
```

```powershell
npm run db:restore               # xem các bản đang có
npm run db:restore <tên file>    # tắt backend trước
npm run migration:run            # rồi bật lại backend
```

Nếu backend chạy bằng Docker: tắt bằng `docker compose stop app`, khôi phục xong thì chạy `docker compose up -d --wait`, không cần `migration:run`.

- Khôi phục không xóa dữ liệu hiện tại: database cũ được đổi tên thành `dataflow_before_<ngày giờ>`. Kiểm tra xong thì tự xóa bằng lệnh `docker compose exec db dropdb -U dataflow <tên database>`.
- Mọi người phải đăng nhập lại sau khi khôi phục, vì phiên đăng nhập không được sao lưu.
- File sao lưu có tên, email và hash mật khẩu của người dùng. Git đã bỏ qua thư mục `backups`. Hãy chép file ra ổ đĩa khác và cất ở nơi chỉ người quản trị mở được.
- Bản sao lưu chỉ có CSDL, chưa gồm các file người dùng tải lên trong thư mục `storage`.

## Test

```powershell
cd backend
npm test
```

Test giao diện bằng Playwright. Cần `npm ci` ở cả `backend` và `frontend`. Lần đầu tải trình duyệt:

```powershell
cd frontend
npx playwright install chromium
```

```powershell
npm run e2e
```

Lệnh này tự build và chạy web app ở cổng 3100. Đăng nhập và các màn Admin dùng API thật. File, xử lý và báo lỗi của User còn dùng API giả trong `frontend/e2e/api-stub.ts`: có API thật nào thì xóa route đó.

Cả hai loại test xóa sạch database `dataflow_test`, không đụng tới `dataflow`, và dùng chung database này nên đừng chạy cùng lúc.
