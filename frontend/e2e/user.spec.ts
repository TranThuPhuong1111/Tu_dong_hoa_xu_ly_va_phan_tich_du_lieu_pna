import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openView, register, test } from './fixtures';

const HEADER = 'Mã đơn;Ngày bán;Sản phẩm;Danh mục;Số lượng;Đơn giá;Mã KH;Kênh bán';
const SMALL_FILE = [
  HEADER,
  'HN001;01/02/2026;Laptop Dell;laptop;2;15.000.000 đ;KH01;ONLINE',
  "HN002;14/03/2026;Chuột <b>'Logitech'</b>;Phụ kiện;1;500.000;;store",
  '=1+1;15/03/2026;Laptop Dell;Laptop;1;15000000;KH02;Online',
].join('\r\n');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let userId: string;

test.beforeEach(async ({ context, page }) => {
  userId = await register(context, 'Nguyễn Thị Lan', 'lan@demo.vn');
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  await expect(page.locator('#v1')).toBeVisible();
});

const pick = (page: Page, content: string | Buffer, name = 'ban_hang_hn.csv'): Promise<void> =>
  page.setInputFiles('#fileIn', { name, mimeType: 'text/csv', buffer: Buffer.from(content) });
const upload = async (page: Page, content: string = SMALL_FILE): Promise<void> => {
  await pick(page, content);
  await expect(page.locator('.fi')).toHaveCount(1);
};
const clean = async (page: Page, rows: string): Promise<void> => {
  await page.click('#toClean');
  await expect(page.locator('#fClean')).toHaveText(rows);
};
/** Turns exactly these formats on, exports them and returns the downloads by extension. */
const exportAs = async (page: Page, formats: string[], files = formats.length) => {
  for (const box of await page.locator('[data-x]').all()) {
    const id = (await box.getAttribute('data-x'))!;
    if ((await box.isChecked()) !== formats.includes(id)) await page.click(`.fmt:has([data-x=${id}])`);
  }
  const downloads: Download[] = [];
  const listen = (download: Download) => downloads.push(download);
  page.on('download', listen);
  await page.click('#doExport');
  await expect(page.locator('#toast')).toContainText(`Đã xuất ${formats.length} định dạng`);
  await expect.poll(() => downloads.length).toBe(files);
  page.off('download', listen);
  const contents = new Map<string, Buffer>();
  for (const download of downloads) {
    const name = download.suggestedFilename().replace(/_\d{4}-\d\d-\d\d\./, '.');
    contents.set(name, readFileSync(await download.path()));
  }
  return contents;
};

// The figures come from the approved HTML demo, given the same three files.
test('TC-14: ba bước với 3 file mẫu ra đúng số liệu của bản HTML', async ({ page }) => {
  await expect(page.locator('#exportBtn')).toBeDisabled();
  await page.click('#demoBtn');
  await expect(page.locator('.fi')).toHaveCount(3);
  await expect(page.locator('#fileSum')).toHaveText('3 file · 2.872 dòng');
  await clean(page, '2.717');
  await page.fill('#q', 'chuot khong day');
  await expect(page.locator('#cleanTbl tbody tr').first()).toContainText('Chuột không dây');

  await page.click('.sw:has([data-r=dedupe])');
  await expect(page.locator('#fClean')).toHaveText('2.788');
  await expect(page.locator('#ruleCount')).toHaveText('6/7 đang bật');
  await page.click('.sw:has([data-r=dedupe])');
  await expect(page.locator('#fClean')).toHaveText('2.717');

  await page.click('#toAnalyze');
  for (const chart of ['#cLine', '#cCat', '#cTop', '#cCh']) {
    await expect(page.locator(`${chart} svg`)).toBeVisible();
  }
  await expect(page.locator('#kpis')).toContainText('36,34 tỷ');
  await expect(page.locator('#kpis')).toContainText('2.716');
  await expect(page.locator('#ins')).toContainText('TP.HCM dẫn đầu với 44,1% doanh thu.');
  await page.selectOption('[data-f=branch]', 'Hà Nội');
  await expect(page.locator('#kpis')).toContainText('12,39 tỷ');
  await expect(page.locator('#clrF')).toBeVisible();
});

test('TC-15, TC-16: xuất mọi định dạng, công thức bị vô hiệu hóa', async ({ page, db }) => {
  await upload(page);
  await clean(page, '3');
  await expect(page.locator('#cleanTbl')).toContainText("Chuột <b>'Logitech'</b>");
  await page.click('#exportBtn');
  const formats = ['xlsx', 'csv', 'json', 'sql', 'parquet', 'html', 'md', 'docx', 'pptx', 'png', 'svg', 'zip'];
  const files = await exportAs(page, formats, 15);
  const charts = ['doanh_thu_theo_thang', 'danh_muc', 'top_san_pham', 'kenh_ban'];
  expect([...files.keys()].sort()).toEqual(
    [
      ...formats.filter((id) => id !== 'svg' && id !== 'png').map((id) => `bao_cao_doanh_thu.${id}`),
      'bao_cao_doanh_thu.png.zip',
      ...charts.map((name) => `${name}.svg`),
    ].sort(),
  );
  const start = (name: string, length: number) =>
    files.get(`bao_cao_doanh_thu.${name}`)!.subarray(0, length).toString('latin1');
  for (const name of ['xlsx', 'docx', 'pptx', 'zip', 'png.zip']) expect(start(name, 2)).toBe('PK');
  expect(start('parquet', 4)).toBe('PAR1');

  const text = (name: string) => files.get(`bao_cao_doanh_thu.${name}`)!.toString();
  expect(text('csv')).toContain(",'=1+1,Hà Nội,Laptop Dell,");
  expect(JSON.parse(text('json')).rows).toHaveLength(3);
  expect(text('sql').match(/INSERT INTO/g)).toHaveLength(3);
  expect(text('html')).toContain('Chuột &lt;b&gt;');
  expect(text('html')).toContain('45.000.000');

  const [job] = await db.query('SELECT exported_formats FROM jobs');
  expect([...(job.exported_formats as string[])].sort()).toEqual([...formats].sort());
});

test('in PDF mở báo cáo trong cửa sổ mới', async ({ page }) => {
  await upload(page);
  await clean(page, '3');
  await page.click('#exportBtn');
  for (const format of ['xlsx', 'html']) await page.click(`.fmt:has([data-x=${format}])`);
  await expect(page.locator('#doExport')).toBeDisabled();
  await page.click('.fmt:has([data-x=pdf])');
  const popup = page.waitForEvent('popup');
  await page.click('#doExport');
  await expect((await popup).locator('svg')).toHaveCount(4);
});

test('TC-11, TC-12: file giả, quá lớn hoặc có macro bị từ chối và báo rõ', async ({ page, db }) => {
  const toast = page.locator('#toast');
  await pick(page, 'a', 'bao_cao.xlsm');
  await expect(toast).toHaveText('Bỏ qua 1 file không phải .csv, .xlsx, .xls');
  await pick(page, Buffer.from('MZ\x90\0\x03\0'), 'virus.csv');
  await expect(toast).toContainText('virus.csv: Nội dung file không đúng định dạng .csv.');
  await pick(page, Buffer.alloc(21 * 1024 * 1024, 'a;b\n'), 'lon.csv');
  await expect(toast).toContainText('lon.csv: File vượt quá 20 MB.');
  await expect(page.locator('.fi')).toHaveCount(0);
  expect(await db.query('SELECT id FROM files')).toEqual([]);
});

test('thiếu cột bắt buộc thì không sang bước 2 được', async ({ page }) => {
  await upload(page, SMALL_FILE.replace('Mã đơn', 'Mã lạ'));
  await expect(page.locator('#mapStat')).toHaveText('Chưa gán: Mã đơn');
  await expect(page.locator('#toClean')).toBeDisabled();
  await page.selectOption('.mapsel[data-j="0"]', 'order_id');
  await expect(page.locator('#toClean')).toBeEnabled();
  await clean(page, '3');
});

test('TC-17: lịch sử xem, tải lại báo cáo và xóa', async ({ page, db }) => {
  await upload(page);
  await clean(page, '3');
  // As after coming back another day: nothing on screen but the history.
  await page.reload();
  await openView(page, 'h');
  await expect(page.locator('#histTbl')).toContainText('3 → 3');
  await expect(page.locator('#histTbl')).toContainText('45,5 tr');
  await page.click('[data-jv]');
  await page.click('#reDl');
  await expect(page.locator('#oScope')).toBeDisabled();
  await expect(page.locator('#oScope')).toHaveValue('all');
  const files = await exportAs(page, ['csv']);
  expect(files.get('bao_cao_doanh_thu.csv')!.toString()).toContain('Laptop Dell');
  await expect(page.locator('#histTbl')).toContainText('CSV');
  await page.click('[data-jd]');
  await expect(page.locator('#histTbl')).toContainText('Chưa có lần xử lý nào');
  expect(await db.query('SELECT id FROM files')).toEqual([]);
});

test('xóa lần xử lý đang mở thì bước 1 bắt đầu lại', async ({ page }) => {
  await upload(page);
  await clean(page, '3');
  await openView(page, 'h');
  await page.click('[data-jd]');
  await expect(page.locator('#histTbl')).toContainText('Chưa có lần xử lý nào');
  await openView(page, '1');
  await expect(page.locator('.fi')).toHaveCount(0);
  await expect(page.locator('#exportBtn')).toBeDisabled();
});

test('TC-18: gửi báo lỗi kèm ảnh và đọc phản hồi của admin', async ({ page, db }) => {
  await openView(page, 's');
  await page.click('#tkForm [type=submit]');
  await expect(page.locator('#fTkTitle')).toHaveClass(/bad/);
  await page.fill('#tkTitle', 'Lỗi <b>đọc file</b>');
  await page.fill('#tkBody', 'Mô tả');
  await page.setInputFiles('#tkImg', { name: 'anh.png', mimeType: 'image/png', buffer: PNG });
  await page.click('#tkForm [type=submit]');
  await expect(page.locator('#toast')).toContainText('Đã gửi báo lỗi T');
  const ticket = page.locator('#myTickets details');
  await expect(ticket).toContainText('Lỗi <b>đọc file</b>');
  await expect(ticket).toContainText('Mới');
  await ticket.locator('summary').click();
  const image = page.waitForEvent('popup');
  await ticket.getByText('Xem ảnh đính kèm').click();
  await expect((await image).locator('img')).toBeVisible();

  await db.query(
    `WITH t AS (UPDATE tickets SET has_unread_reply = true WHERE owner_id = $1 RETURNING id)
     INSERT INTO ticket_messages (ticket_id, author_id, body) SELECT id, NULL, 'Đã sửa xong' FROM t`,
    [userId],
  );
  await page.reload();
  await expect(page.locator('#cntUser')).toHaveText('1');
  await openView(page, 's');
  await expect(ticket).toContainText('Đã sửa xong');
  await expect(page.locator('#cntUser')).toBeHidden();
  await expect
    .poll(async () => (await db.query('SELECT has_unread_reply FROM tickets'))[0])
    .toEqual({ has_unread_reply: false });
});

test('API lỗi thì báo rõ, hết phiên thì về màn đăng nhập', async ({ page, db }) => {
  await page.route('**/api/me/jobs', (route) =>
    route.fulfill({ status: 500, json: { message: 'Internal server error' } }),
  );
  await openView(page, 'h');
  await expect(page.locator('#histTbl')).toContainText('Máy chủ gặp lỗi. Vui lòng thử lại.');
  await db.query('DELETE FROM sessions');
  await openView(page, 's');
  await expect(page.locator('#loginForm')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('hết hạn');
});

test('TC-24: các màn user vừa màn hình điện thoại', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(page);
  await expectNoSidewaysScroll(page);
  await openView(page, '2');
  await expect(page.locator('#fClean')).toHaveText('3');
  await expectNoSidewaysScroll(page);
  await openView(page, '3');
  await expect(page.locator('#cLine svg')).toBeVisible();
  await expectNoSidewaysScroll(page);
  for (const view of ['h', 's']) {
    await openView(page, view);
    await expectNoSidewaysScroll(page);
  }
});
