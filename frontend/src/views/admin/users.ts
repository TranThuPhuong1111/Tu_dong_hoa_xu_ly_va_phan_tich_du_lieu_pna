import { api } from '../../api';
import type { AdminUser, User } from '../../api/types';
import { $, $$, errorMessage, esc, fold, formatDateTime, formatNumber, toast } from '../../lib/dom';
import { initials, onShow } from '../../shell';
import { openFilesOf } from './files';

let users: AdminUser[] = [];
let turn = 0;
/** Admins cannot change their own role, so they cannot lock themselves out. */
let ownId = '';
export const setCurrentAdmin = (admin: User): void => {
  ownId = admin.id;
};

const field = (id: string) => $<HTMLInputElement | HTMLSelectElement>(id);

function buttons(user: AdminUser): string {
  const button = (action: string, label: string): string =>
    `<button class="btn sm" data-act="${action}" data-id="${esc(user.id)}">${label}</button>`;
  if (user.role === 'admin') return user.id === ownId ? '' : button('role', 'Đổi vai trò');
  return [
    button('files', 'Xem file'),
    button('role', 'Đổi vai trò'),
    button('lock', user.status === 'active' ? 'Khóa' : 'Mở khóa'),
  ].join(' ');
}

function renderTable(emptyText = 'Không tìm thấy người dùng.'): void {
  const q = fold(field('#uq').value);
  const role = field('#uRole').value;
  const status = field('#uStatus').value;
  const rows = users
    .filter(
      (u) =>
        (!q || fold(`${u.name} ${u.email}`).includes(q)) &&
        (!role || u.role === role) &&
        (!status || u.status === status),
    )
    .map(
      (u) => `<tr><td><div style="display:flex;gap:10px;align-items:center"><div class="av" style="width:28px;height:28px;font-size:11px">${esc(initials(u.name))}</div><div><div style="font-weight:600">${esc(u.name)}</div><div class="faint" style="font-size:12px">${esc(u.email)}</div></div></div></td>
    <td>${u.role === 'admin' ? '<span class="tag n">Admin</span>' : 'User'}</td><td>${u.provider === 'google' ? 'Google' : 'Mật khẩu'}</td><td class="num">${new Date(u.createdAt).toLocaleDateString('vi-VN')}</td><td class="num">${u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '–'}</td>
    <td class="r num">${formatNumber(u.jobCount)}</td><td><span class="tag ${u.status === 'active' ? 'ok' : 'bad'}">${u.status === 'active' ? 'Hoạt động' : 'Đã khóa'}</span></td>
    <td style="text-align:right">${buttons(u)}</td></tr>`,
    );
  $('#a2Sub').textContent = `${formatNumber(users.length)} tài khoản`;
  $('#userTbl').innerHTML =
    '<thead><tr><th>Người dùng</th><th>Vai trò</th><th>Đăng nhập bằng</th><th>Ngày tạo</th><th>Hoạt động gần nhất</th><th class="r">Số file</th><th>Trạng thái</th><th></th></tr></thead><tbody>' +
    (rows.join('') || `<tr><td colspan="8" class="empty">${esc(emptyText)}</td></tr>`) +
    '</tbody>';
  $$<HTMLButtonElement>('#userTbl [data-act]').forEach((button) => {
    const user = users.find(({ id }) => id === button.dataset.id)!;
    button.onclick = () => {
      if (button.dataset.act === 'files') openFilesOf(user.id);
      else if (button.dataset.act === 'role') void changeRole(user, button);
      else void toggleLock(user, button);
    };
  });
}

async function update(
  user: AdminUser,
  change: Partial<Pick<AdminUser, 'status' | 'role'>>,
  button: HTMLButtonElement,
  success: string,
): Promise<void> {
  button.disabled = true;
  try {
    const updated = await api.adminUpdateUser(user.id, change);
    users = users.map((u) => (u.id === updated.id ? updated : u));
    toast(success);
    renderTable();
  } catch (error) {
    button.disabled = false;
    toast(errorMessage(error));
  }
}

function toggleLock(user: AdminUser, button: HTMLButtonElement): Promise<void> {
  const lock = user.status === 'active';
  return update(
    user,
    { status: lock ? 'locked' : 'active' },
    button,
    `${lock ? 'Đã khóa' : 'Đã mở khóa'} ${user.email}`,
  );
}

async function changeRole(user: AdminUser, button: HTMLButtonElement): Promise<void> {
  const promote = user.role === 'user';
  const question = promote
    ? `Cho ${user.email} quyền admin? Người này sẽ quản lý được mọi tài khoản.`
    : `Gỡ quyền admin của ${user.email}?`;
  if (!confirm(question)) return;
  await update(
    user,
    { role: promote ? 'admin' : 'user' },
    button,
    `${promote ? 'Đã cấp quyền admin cho' : 'Đã gỡ quyền admin của'} ${user.email}`,
  );
}

async function load(): Promise<void> {
  const mine = ++turn;
  if (!users.length) renderTable('Đang tải…');
  try {
    const latest = await api.adminListUsers();
    if (mine !== turn) return;
    users = latest;
    renderTable();
  } catch (error) {
    if (mine !== turn) return;
    users = [];
    renderTable(errorMessage(error));
  }
}

export function resetAdminUsers(): void {
  turn++;
  users = [];
  ownId = '';
  field('#uq').value = field('#uRole').value = field('#uStatus').value = '';
}

export function initAdminUsers(): void {
  for (const id of ['#uq', '#uRole', '#uStatus']) field(id).oninput = () => renderTable();
  onShow('a2', () => void load());
}
