import { createHash } from 'node:crypto';
import { expect, login, PASSWORD, register, test } from './fixtures';

const LAN = 'lan@demo.vn';

test('đăng ký rồi vào thẳng, tải lại trang vẫn đăng nhập, đăng xuất được', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.demo')).toBeHidden();
  await page.click('[data-modal=mRegister]');
  await page.fill('#rgName', 'Nguyễn Thị Lan');
  await page.fill('#rgEmail', LAN);

  await page.fill('#rgPass', 'bay-ky7');
  await page.click('#rgSend');
  await expect(page.locator('#rgErr')).toHaveText('Mật khẩu tối thiểu 8 ký tự.');
  await page.fill('#rgPass', '12345678');
  await page.click('#rgSend');
  await expect(page.locator('#rgErr')).toContainText('quá dễ đoán');

  await page.fill('#rgPass', PASSWORD);
  await page.click('#rgSend');
  await expect(page.locator('#acName')).toHaveText('Nguyễn Thị Lan');
  await page.reload();
  await expect(page.locator('#v1')).toBeVisible();
  expect(await page.evaluate(() => document.cookie)).toBe('');

  await page.click('#logout');
  await expect(page.locator('#loginForm')).toBeVisible();
  await page.reload();
  await expect(page.locator('#loginForm')).toBeVisible();
});

test('TC-01, TC-02: đăng nhập đúng vai trò, sai thì báo lỗi chung', async ({
  page,
  context,
  db,
}) => {
  await register(context, 'Lan', LAN);
  await context.clearCookies();
  await page.goto('/');
  await login(page, LAN, 'sai-mat-khau');
  await expect(page.locator('#passErr')).toHaveText('Email hoặc mật khẩu không đúng.');
  await login(page, 'lan');
  await expect(page.locator('#navUser')).toBeVisible();
  await expect(page.locator('#navAdmin')).toBeHidden();

  await db.query(`UPDATE users SET role = 'admin'`);
  await page.reload();
  await expect(page.locator('#navAdmin')).toBeVisible();
  await expect(page.locator('#navUser')).toBeHidden();
});

test('TC-03: sai mật khẩu 5 lần thì khóa tạm', async ({ page, context }) => {
  await register(context, 'Lan', LAN);
  await context.clearCookies();
  await page.goto('/');
  for (let i = 0; i < 5; i++) {
    const answer = page.waitForResponse('**/api/auth/login');
    await login(page, LAN, 'sai-mat-khau');
    expect((await answer).status()).toBe(401);
  }
  await login(page, LAN);
  await expect(page.locator('#passErr')).toContainText('Thử lại sau 15 phút');
});

test('TC-04, TC-05: đặt lại mật khẩu bằng link, link chỉ dùng một lần', async ({
  page,
  context,
  db,
}) => {
  const id = await register(context, 'Lan', LAN);
  await context.clearCookies();
  await page.goto('/');
  await page.click('[data-modal=mForgot]');
  await page.fill('#fgEmail', 'khong-co@demo.vn');
  await page.click('#fgSend');
  await expect(page.locator('#toast')).toContainText('Đã gửi link đặt lại mật khẩu');

  // Stands in for the link in the mail, which the tests cannot receive.
  await db.query(
    `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '15 minutes')`,
    [createHash('sha256').update('token-thu').digest('hex'), id],
  );
  const reset = async (password: string) => {
    await page.goto('/?reset=token-thu');
    await expect(page).not.toHaveURL(/reset/);
    await page.fill('#rsPass', password);
    await page.fill('#rsPass2', password);
    await page.click('#rsSend');
  };
  await reset('hoa-sen-moi');
  await expect(page.locator('#toast')).toContainText('Đã đổi mật khẩu');
  await login(page, LAN, 'hoa-sen-moi');
  await expect(page.locator('#v1')).toBeVisible();

  await reset('hoa-sen-ba');
  await expect(page.locator('#rsErr')).toContainText('không hợp lệ hoặc đã hết hạn');
});
