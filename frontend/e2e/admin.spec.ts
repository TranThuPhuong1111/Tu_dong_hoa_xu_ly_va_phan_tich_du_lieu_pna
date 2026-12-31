import { expect, expectNoSidewaysScroll, login, openView, register, test } from './fixtures';

let lan: string;
let admin: string;

test.beforeEach(async ({ context, page, db }) => {
  lan = await register(context, 'Nguyễn Thị Lan', 'lan@demo.vn');
  admin = await register(context, 'Ngô Quang Minh', 'admin@demo.vn');
  await db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin]);
  // What the file, job and ticket APIs will write.
  await db.query(
    `WITH j AS (
       INSERT INTO jobs (owner_id, status, raw_rows, clean_rows, exported_formats, summary_json)
       VALUES ($1, 'done', 1333, 1270, '{xlsx,html}', '{"revenue": 987654321}') RETURNING id
     ), f AS (
       INSERT INTO files (owner_id, original_name, size_bytes, mime, storage_key)
       VALUES ($1, 'Sales_HCM_2026.xlsx', 84213, 'x', 'k1') RETURNING id
     )
     INSERT INTO job_files SELECT j.id, f.id, 0, 'HCM', '{}' FROM j, f`,
    [lan],
  );
  await db.query(
    `WITH t AS (
       INSERT INTO tickets (owner_id, type, title)
       VALUES ($1, 'file', 'Không đọc được <img src=x onerror=alert(1)>') RETURNING id
     )
     INSERT INTO ticket_messages (ticket_id, author_id, body) SELECT id, $1, 'Sheet 3 không thấy.' FROM t`,
    [lan],
  );
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  await expect(page.locator('#aKpis .kpi').first()).toBeVisible();
});

test('Tổng quan lấy số từ CSDL, trả lời báo lỗi được lưu lại', async ({ page, db }) => {
  await expect(page.locator('#aKpis .kpi .v').nth(0)).toHaveText('1');
  await expect(page.locator('#aKpis .kpi .v').nth(2)).toHaveText('1');
  await expect(page.locator('#cntAdmin')).toHaveText('1');

  await page.click('#aRecent [data-open]');
  await expect(page.locator('#adDetail h3')).toContainText('<img src=x onerror=alert(1)>');
  await page.fill('#reply', 'Mình đang xem.');
  await page.click('#rpSend');
  await expect(page.locator('#adDetail .bub.me')).toContainText('Mình đang xem.');
  await expect(page.locator('#cntAdmin')).toBeHidden();
  expect(await db.query('SELECT status, has_unread_reply FROM tickets')).toEqual([
    { status: 'in_progress', has_unread_reply: true },
  ]);
});

test('TC-08: khóa tài khoản thì user bị đăng xuất và không vào lại được', async ({
  page,
  browser,
}) => {
  const other = await browser.newContext();
  const userPage = await other.newPage();
  await userPage.goto('/');
  await login(userPage, 'lan@demo.vn');
  await expect(userPage.locator('#v1')).toBeVisible();

  await openView(page, 'a2');
  const lock = page.locator(`[data-act=lock][data-id="${lan}"]`);
  await lock.click();
  await expect(lock).toHaveText('Mở khóa');

  await userPage.reload();
  await expect(userPage.locator('#loginForm')).toBeVisible();
  await login(userPage, 'lan@demo.vn');
  await expect(userPage.locator('#passErr')).toHaveText(
    'Tài khoản đã bị khóa. Liên hệ quản trị viên.',
  );
  await other.close();

  await openView(page, 'a5');
  await expect(page.locator('#auditTbl')).toContainText('Khóa tài khoản');
});

test('đổi vai trò, admin không có nút trên dòng của chính mình', async ({ page, db }) => {
  await openView(page, 'a2');
  await expect(page.locator('#userTbl tbody tr')).toHaveCount(2);
  await expect(page.locator(`#userTbl [data-id="${admin}"]`)).toHaveCount(0);
  await page.click(`[data-act=role][data-id="${lan}"]`);
  await expect
    .poll(() => db.query('SELECT role FROM users WHERE id = $1', [lan]))
    .toEqual([{ role: 'admin' }]);
});

test('TC-20: file chỉ có metadata, không có doanh thu', async ({ page }) => {
  await openView(page, 'a3');
  await expect(page.locator('#fileTbl')).toContainText('Sales_HCM_2026.xlsx');
  await expect(page.locator('#fileTbl')).toContainText('1.333 → 1.270');
  await page.click('[data-ja]');
  await expect(page.locator('#mJob')).toContainText('không mở được');
  await expect(page.locator('#mJob')).not.toContainText('Doanh thu');
});

test('các màn admin vừa màn hình điện thoại', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const view of ['a1', 'a2', 'a3', 'a4', 'a5']) {
    const answer = page.waitForResponse('**/api/admin/**');
    await openView(page, view);
    await answer;
    await expectNoSidewaysScroll(page);
  }
});
