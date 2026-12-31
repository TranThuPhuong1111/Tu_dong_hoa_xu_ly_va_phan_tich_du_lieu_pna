export const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
export const $$ = <T extends HTMLElement = HTMLElement>(selector: string): T[] => [
  ...document.querySelectorAll<T>(selector),
];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"]/g, (c) => ENTITIES[c]);

export const formatNumber = (n: number): string => Math.round(n).toLocaleString('vi-VN');

/** VND in short form: 27,88 tỷ, 812,5 tr. */
export const formatMoney = (n: number): string => {
  const short = (value: number, digits: number): string =>
    value.toLocaleString('vi-VN', { maximumFractionDigits: digits });
  if (n >= 1e9) return `${short(n / 1e9, 2)} tỷ`;
  if (n >= 1e6) return `${short(n / 1e6, 1)} tr`;
  return formatNumber(n);
};

export const formatPercent = (n: number): string => n.toFixed(1).replace('.', ',');

export const formatSize = (bytes: number): string => {
  const [value, unit] = bytes >= 1024 ** 2 ? [bytes / 1024 ** 2, 'MB'] : [bytes / 1024, 'KB'];
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${unit}`;
};

export const formatDateTime = (iso: string): string => {
  const date = new Date(iso);
  return `${date.toLocaleDateString('vi-VN')} ${date.toTimeString().slice(0, 5)}`;
};

/** 2026-03 -> 03/2026 */
export const formatMonth = (month: string): string => `${month.slice(5)}/${month.slice(0, 4)}`;

/** Lowercases and strips Vietnamese diacritics, for matching and searching. */
export const fold = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

let toastTimer: ReturnType<typeof setTimeout>;
export function toast(message: string): void {
  const el = $('#toast');
  el.textContent = message;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.style.display = 'none'), 2600);
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Có lỗi xảy ra, vui lòng thử lại.';
