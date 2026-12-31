import type { Page } from '@playwright/test';
import { stubUserApi, type Stub } from './api-stub';
import { expect, expectNoSidewaysScroll, openView, register, test } from './fixtures';

let stub: Stub;

test.beforeEach(async ({ context, page }) => {
  await register(context, 'Nguyễn Thị Lan', 'lan@demo.vn');
  stub = await stubUserApi(context);
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  await expect(page.locator('#v1')).toBeVisible();
});

const upload = async (page: Page): Promise<void> => {
  await page.setInputFiles('#fileIn', {
    name: 'ban_hang.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('a'),
  });
  await expect(page.locator('.fi')).toHaveCount(1);
};

test('nhập file, làm sạch, phân tích rồi xuất báo cáo', async ({ page }) => {
  await expect(page.locator('#exportBtn')).toBeDisabled();
  await upload(page);
  await page.click('#toClean');

  await expect(page.locator('#fClean')).toHaveText('90');
  await expect(page.locator('#cleanTbl tbody tr')).toHaveCount(2);
  await expect(page.locator('#cleanTbl')).toContainText("Chuột <b>'Logitech'</b>");
  await page.fill('#q', 'dell');
  await expect(page.locator('#cleanTbl tbody tr')).toHaveCount(1);

  await page.click('.sw:has([data-r=dedupe])');
  await expect(page.locator('#fClean')).toHaveText('95');
  await expect(page.locator('#ruleCount')).toHaveText('6/7 đang bật');
  expect(stub.calls.find(({ method }) => method === 'PATCH')?.body).toMatchObject({
    rules: { dedupe: false },
  });

  await page.click('#toAnalyze');
  for (const chart of ['#cLine', '#cCat', '#cTop', '#cCh']) {
    await expect(page.locator(`${chart} svg`)).toBeVisible();
  }
  await expect(page.locator('#kpis')).toContainText('2,7');
  await expect(page.locator('#ins b')).toHaveText('tăng 25%');
  await page.selectOption('[data-f=branch]', 'Hà Nội');
  await expect(page.locator('#clrF')).toBeVisible();

  await page.click('#exportBtn');
  await page.click('.fmt:has([data-x=sql])');
  const names: string[] = [];
  page.on('download', (download) =>
    names.push(download.suggestedFilename().replace(/_\d{4}-.*\./, '.')),
  );
  await page.click('#doExport');
  await expect(page.locator('#toast')).toContainText('Đã xuất 3 định dạng · 45 dòng');
  await expect
    .poll(() => names.sort())
    .toEqual(['bao_cao_doanh_thu.html', 'bao_cao_doanh_thu.sql', 'bao_cao_doanh_thu.xlsx']);
  expect(stub.calls.find(({ path }) => path.endsWith('/exports'))?.body).toEqual({
    formats: ['sql'],
  });
});

test('in PDF mở báo cáo trong cửa sổ mới', async ({ page }) => {
  await upload(page);
  await page.click('#toClean');
  await expect(page.locator('#fClean')).toHaveText('90');
  await page.click('#exportBtn');
  for (const format of ['xlsx', 'html']) await page.click(`.fmt:has([data-x=${format}])`);
  await expect(page.locator('#doExport')).toBeDisabled();
  await page.click('.fmt:has([data-x=pdf])');
  const popup = page.waitForEvent('popup');
  await page.click('#doExport');
  await expect((await popup).locator('svg')).toHaveCount(4);
});

test('bỏ qua file có macro, báo rõ khi máy chủ từ chối file', async ({ page }) => {
  const pick = (name: string) =>
    page.setInputFiles('#fileIn', { name, mimeType: 'text/csv', buffer: Buffer.from('a') });
  await pick('bao_cao.xlsm');
  await expect(page.locator('#toast')).toHaveText('Bỏ qua 1 file không phải .csv, .xlsx, .xls');
  expect(stub.calls.some(({ path }) => path === '/files')).toBe(false);

  stub.failure = { status: 413, message: 'File vượt quá 20 MB.' };
  await pick('ban_hang.csv');
  await expect(page.locator('#toast')).toContainText('ban_hang.csv: File vượt quá 20 MB.');
  await expect(page.locator('.fi')).toHaveCount(0);
});

test('thiếu cột bắt buộc thì không sang bước 2 được', async ({ page }) => {
  stub.file = { columnMap: { date: 1, product: 2, quantity: 3, unit_price: 4 } };
  await upload(page);
  await expect(page.locator('#mapStat')).toHaveText('Chưa gán: Mã đơn');
  await expect(page.locator('#toClean')).toBeDisabled();
  await page.selectOption('.mapsel[data-j="0"]', 'order_id');
  await expect(page.locator('#toClean')).toBeEnabled();
});

test('lịch sử: xem, tải lại báo cáo và xóa', async ({ page }) => {
  stub.history = [
    {
      id: 'j9',
      createdAt: '2026-12-30T03:00:00Z',
      files: ['ban_hang.csv'],
      rawRows: 100,
      cleanRows: 90,
      revenue: 2_700_000_000,
      exportedFormats: ['xlsx'],
      status: 'done',
    },
  ];
  await openView(page, 'h');
  await expect(page.locator('#histTbl')).toContainText('100 → 90');
  await page.click('[data-jv]');
  await page.click('#reDl');
  await expect(page.locator('#oScope')).toBeDisabled();
  await expect(page.locator('#oScope')).toHaveValue('all');
  await page.click('#closeDr');
  await page.click('[data-jd]');
  await expect(page.locator('#histTbl')).toContainText('Chưa có lần xử lý nào');
});

test('gửi báo lỗi và đọc phản hồi của admin', async ({ page }) => {
  const at = '2026-12-30T03:00:00Z';
  stub.tickets = [
    {
      id: 't0',
      number: 100,
      type: 'file',
      title: 'Lỗi <b>cũ</b>',
      status: 'in_progress',
      context: '',
      hasAttachment: false,
      hasUnreadReply: true,
      createdAt: at,
      messages: [
        { author: 'Lan', fromAdmin: false, body: 'Hỏi', createdAt: at },
        { author: 'Quản trị', fromAdmin: true, body: 'Đã sửa xong', createdAt: at },
      ],
    },
  ];
  await openView(page, 's');
  await expect(page.locator('#myTickets')).toContainText('Lỗi <b>cũ</b>');
  await expect.poll(() => stub.calls.some(({ path }) => path === '/tickets/t0/seen')).toBe(true);

  await page.click('#tkForm [type=submit]');
  await expect(page.locator('#fTkTitle')).toHaveClass(/bad/);
  await page.fill('#tkTitle', 'Không đọc được file');
  await page.fill('#tkBody', 'Mô tả');
  await page.click('#tkForm [type=submit]');
  await expect(page.locator('#toast')).toContainText('T101');
  await expect(page.locator('#myTickets details')).toHaveCount(2);
});

test('API lỗi thì báo rõ, hết phiên thì về màn đăng nhập', async ({ page }) => {
  stub.failure = { status: 404, message: 'Cannot GET /api/me/jobs' };
  await openView(page, 'h');
  await expect(page.locator('#histTbl')).toContainText('Máy chủ chưa có chức năng này.');
  stub.failure = { status: 401, message: 'Vui lòng đăng nhập.' };
  await openView(page, 's');
  await expect(page.locator('#loginForm')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('hết hạn');
});

test('các màn user vừa màn hình điện thoại', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(page);
  await expectNoSidewaysScroll(page);
  await openView(page, '2');
  await expect(page.locator('#fClean')).toHaveText('90');
  await expectNoSidewaysScroll(page);
  await openView(page, '3');
  await expect(page.locator('#cLine svg')).toBeVisible();
  await expectNoSidewaysScroll(page);
  for (const view of ['h', 's']) {
    await openView(page, view);
    await expectNoSidewaysScroll(page);
  }
});
