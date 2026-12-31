export const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
export const $$ = <T extends HTMLElement = HTMLElement>(selector: string): T[] => [
  ...document.querySelectorAll<T>(selector),
];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"]/g, (c) => ENTITIES[c]);

export const formatNumber = (n: number): string => Math.round(n).toLocaleString('vi-VN');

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
