import type { User } from './api/types';
import { $, $$ } from './lib/dom';

export type View = '1' | '2' | '3' | 'h' | 's' | 'a1' | 'a2' | 'a3' | 'a4' | 'a5';

const CRUMBS: Record<View, string> = {
  '1': 'Nhập dữ liệu',
  '2': 'Làm sạch',
  '3': 'Phân tích & xuất',
  h: 'Lịch sử xử lý',
  s: 'Báo lỗi & hỗ trợ',
  a1: 'Quản trị / Tổng quan',
  a2: 'Quản trị / Người dùng',
  a3: 'Quản trị / File đã xử lý',
  a4: 'Quản trị / Báo lỗi',
  a5: 'Quản trị / Nhật ký',
};

export const initials = (name: string): string =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

const renderers: Partial<Record<View, () => void>> = {};
/** `render` runs every time the view is opened. */
export const onShow = (view: View, render: () => void): void => {
  renderers[view] = render;
};

/** The last of the three steps the user was on, sent along with a bug report. */
let lastStep: View = '1';
export const lastStepName = (): string => `Bước ${lastStep} – ${CRUMBS[lastStep]}`;

export function show(view: View): void {
  const target = document.getElementById(`v${view}`) ?? $('#vsoon');
  if (view <= '3') lastStep = view;
  $$('.view').forEach((el) => el.classList.toggle('on', el === target));
  $$('.st').forEach((el) => {
    const step = el.dataset.v!;
    el.classList.toggle('on', step === view);
    el.classList.toggle('done', view <= '3' && step < view);
  });
  $('#crumb').textContent = CRUMBS[view];
  renderers[view]?.();
  window.scrollTo({ top: 0 });
}

export function enterApp(user: User): void {
  const admin = user.role === 'admin';
  document.body.classList.remove('auth');
  $('#navUser').classList.toggle('on', !admin);
  $('#navAdmin').classList.toggle('on', admin);
  $('#exportBtn').style.display = $('#sideInfo').style.display = admin ? 'none' : '';
  $('#roleBadge').textContent = admin ? 'Admin' : 'User';
  $('#acAv').textContent = initials(user.name);
  $('#acName').textContent = user.name;
  $('#acMail').textContent = user.email;
  lastStep = '1';
  show(admin ? 'a1' : '1');
}

export function initShell(): void {
  $$('.st').forEach((el) => (el.onclick = () => show(el.dataset.v as View)));
}

export const openDialog = (id: string): void => $(`#${id}`).classList.add('on');
export const closeDialogs = (): void => $$('.modal').forEach((el) => el.classList.remove('on'));
