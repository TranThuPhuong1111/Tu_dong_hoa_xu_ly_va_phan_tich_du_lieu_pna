# Tự động hóa xử lý và phân tích dữ liệu

Web app nhận file CSV/Excel, tự làm sạch, phân tích và xuất báo cáo. Có hai vai trò: User và Admin.

Tài liệu: [kiến trúc](docs/architecture.md) · [CSDL](docs/database.md) · [hợp đồng API](docs/contract.md)

## Chạy trên máy (Windows, PowerShell)

Cần Node.js 22 trở lên và Docker Desktop.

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

## Test

```powershell
cd backend
npm test
```

Test xóa sạch database `dataflow_test`, không đụng tới `dataflow`.
