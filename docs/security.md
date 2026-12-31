# Bảo mật (task 5.1)

Mô hình đe dọa và checklist theo OWASP Top 10 bản 2021. Cập nhật 31/12/2026, dựa trên nhánh `phuongtt/security`.

## Cần bảo vệ gì, khỏi ai

| Tài sản | Vì sao quan trọng |
|---|---|
| Nội dung file và kết quả phân tích | Số liệu kinh doanh, có thể có tên và số điện thoại khách. Chỉ chủ file được xem, admin cũng không |
| Tài khoản và phiên đăng nhập | Chiếm được là đọc được mọi file của người đó |
| Quyền admin | Khóa, mở tài khoản và đổi vai trò được |
| `.env` | Mật khẩu CSDL, SMTP, Google |

| Kẻ tấn công | Làm được gì |
|---|---|
| Người lạ trên mạng | Gọi các API công khai, dò mật khẩu, dụ người dùng mở trang độc |
| User có tài khoản | Đổi id trong URL, gọi API admin, tải file độc, gửi báo lỗi chứa mã độc cho admin đọc |
| Admin tò mò | Tìm cách xem nội dung file của user |

```mermaid
flowchart LR
  B["Trình duyệt<br/>(không tin)"] -->|"1 cookie, JSON, file"| N["NestJS"]
  N -->|"2 SQL có tham số"| P[("PostgreSQL")]
  N -->|"3 file đã kiểm tra"| Y["Pipeline Python"]
  N -->|"4 link đặt lại mật khẩu"| M["SMTP"]
  N -->|"5 file xuất"| B
```

Mọi dữ liệu qua đường 1 đều phải kiểm tra lại ở backend. File ở đường 3 và 5 do user kiểm soát nội dung.

## Checklist

✅ đã làm, có test hoặc đã thử · 🟡 làm một phần · ⬜ chưa làm

| OWASP | Mức | Yêu cầu | Trạng thái | Bằng chứng hoặc việc còn lại |
|---|---|---|---|---|
| A01 Kiểm soát truy cập | Cao | Mọi API cần đăng nhập, trừ API đánh dấu `@Public()` | ✅ | `auth.e2e-spec.ts` |
| | Cao | User gọi `/admin/*` nhận 403 và bị ghi nhật ký (TC-07) | ✅ | `auth.e2e-spec.ts`, `admin.e2e-spec.ts` |
| | Cao | API admin chỉ trả metadata file (TC-20) | ✅ | `admin.e2e-spec.ts` |
| | Cao | User A không đọc được file, job, báo lỗi của user B (TC-13) | ⬜ 5.6 | Chờ API của Phụ trách B |
| | Cao | Trang khác không gửi được yêu cầu thay người dùng (CSRF) | ✅ 5.5 | `SameOriginGuard` áp dụng cho mọi API, thêm vào `SameSite=Lax`. `auth.e2e-spec.ts`, đã thử bằng một trang giả trên trình duyệt |
| A02 Mã hóa | Cao | Mật khẩu băm bằng argon2, token phiên và token đặt lại chỉ lưu hash | ✅ | `auth.e2e-spec.ts` |
| | Cao | HTTPS và HSTS trên máy chủ thật | 🟡 5.7 | Đã có HSTS, và backend không khởi động nếu `APP_URL` không phải `https://` (trừ `localhost`). Còn chứng chỉ và chuyển HTTP sang HTTPS, làm ở reverse proxy trong 7.1 |
| | Cao | Không gửi mật khẩu SMTP qua kết nối không mã hóa | ✅ | Đã thử với máy chủ SMTP không có TLS |
| A03 Chèn mã | Cao | SQL luôn dùng tham số | ✅ | Đã rà code của Phụ trách A. Code của Phụ trách B rà khi có |
| | Cao | Tên, tiêu đề, nội dung do user nhập hiện ra dưới dạng chữ (XSS) | ✅ | Đã thử tên và báo lỗi chứa `<img onerror>`, `<script>` trên các màn admin |
| | Cao | Ô bắt đầu bằng `=`, `+`, `-`, `@` bị vô hiệu hóa khi xuất (TC-16) | ⬜ 5.3 | Đã chốt quy tắc trong `contract.md`. Chờ API xuất file |
| A04 Thiết kế | Cao | Sai mật khẩu 5 lần thì khóa tạm 15 phút, theo cặp tài khoản và IP (TC-03) | ✅ 5.4 | `auth.e2e-spec.ts` |
| | Cao | Link đặt lại dùng một lần, hết hạn sau 15 phút (TC-05) | ✅ 1.7 | `auth.e2e-spec.ts` |
| | Cao | Giới hạn dung lượng, loại file, chặn macro và zip bomb (TC-11, TC-12) | ⬜ 5.2 | Đã chốt quy tắc trong `contract.md`: 20 MB mỗi file, không nhận `.xlsm`. Chờ API tải file |
| | Trung bình | Giới hạn số lần gọi `/auth/register` và `/auth/forgot-password` theo IP | ✅ | Đăng ký 20 lần, quên mật khẩu 10 lần mỗi giờ. `auth.e2e-spec.ts` |
| A05 Cấu hình | Cao | Thiếu SMTP ở production thì không khởi động, link đặt lại không ra log | ✅ 1.7 | `mail.e2e-spec.ts` |
| | Trung bình | Header CSP, HSTS, `nosniff`, chặn nhúng iframe, bỏ `X-Powered-By` | ✅ 5.7 | `security.e2e-spec.ts`. Đã chạy các màn User và Admin với bản build kèm CSP, không có vi phạm. CSP vẫn cho phép style nội tuyến vì bản HTML đã duyệt dùng nhiều |
| | Trung bình | Không mở CORS | ✅ 5.7 | `security.e2e-spec.ts` |
| | Cao | Bí mật chỉ nằm trong `.env` | ✅ 5.7 | `.env` bị Git bỏ qua và chưa từng được commit. Lịch sử commit được quét trước mỗi lần push |
| A06 Thư viện | Trung bình | Thư viện npm không có lỗ hổng đã biết | ✅ 5.8 | `npm audit` ngày 31/12/2026: 0 ở cả backend và frontend, tính cả công cụ build. `overrides` trong `backend/package.json` giữ `minimatch` ở bản đã vá, bỏ được khi `@nestjs/cli` tự dùng bản đó |
| | Trung bình | Thư viện Python của pipeline không có lỗ hổng đã biết | ⬜ 5.8 | Chạy `pip-audit` khi Phụ trách B đưa pipeline vào repo |
| A07 Xác thực | Cao | Không lộ email tồn tại khi đăng nhập hoặc quên mật khẩu | ✅ | `auth.e2e-spec.ts`. `/auth/register` vẫn báo email đã đăng ký, chấp nhận để người dùng hiểu lỗi |
| | Cao | Cookie `HttpOnly`, `SameSite=Lax`, `Secure` ở mọi nơi trừ máy dev | ✅ | `session-cookie.ts` |
| | Cao | Khóa tài khoản hoặc đổi mật khẩu thì mọi phiên bị đăng xuất | ✅ | `admin.e2e-spec.ts`, `auth.e2e-spec.ts` |
| | Trung bình | Chính sách mật khẩu | ✅ 5.5 | 8 đến 128 ký tự, từ chối mật khẩu phổ biến và mật khẩu trùng email |
| A08 Toàn vẹn | Trung bình | Cài thư viện theo lockfile, CI chạy lint, build và test | ✅ | `.github/workflows/ci.yml` |
| | Trung bình | Sao lưu và khôi phục được CSDL | ✅ 5.9 | `backend/scripts/db.mjs`. Diễn tập ngày 31/12/2026: phá dữ liệu rồi khôi phục, các bảng giống hệt trước đó. File hỏng thì dữ liệu hiện tại giữ nguyên. Chưa có: sao lưu tự động hằng ngày (7.1) và sao lưu file tải lên |
| A09 Nhật ký | Trung bình | Ghi đăng nhập, khóa tạm, bị từ chối, thao tác của admin | ✅ | `auth.e2e-spec.ts`, `admin.e2e-spec.ts` |
| | Trung bình | Ghi xử lý file, xóa file, gửi báo lỗi | ⬜ | Phụ trách B gọi `AuditService` |
| A10 SSRF | Thấp | Backend không tải URL do user nhập | ✅ | Không có API nào nhận URL |

## Rủi ro còn lại đã biết

- **Dò mật khẩu từ nhiều IP:** mỗi IP có 5 lần thử, nên kẻ có nhiều IP vẫn dò được chậm. Đây là cái giá của việc không cho người lạ khóa tài khoản người khác. Chặn mật khẩu phổ biến (5.5) làm việc này khó hơn.
- **Dò một mật khẩu trên nhiều tài khoản:** một IP có thể thử mỗi tài khoản 5 lần. Cần thêm giới hạn tổng theo IP nếu mở ra Internet.
- **`TRUST_PROXY` đặt sai:** backend tính nhầm IP nên khóa nhầm người. Phải kiểm tra lại khi dựng máy chủ (7.1).
