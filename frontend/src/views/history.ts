import { api } from '../api';
import type { HistoryEntry } from '../api/types';
import { jobStatusTag } from '../labels';
import {
  $,
  $$,
  errorMessage,
  esc,
  fold,
  formatDateTime,
  formatMoney,
  formatNumber,
  toast,
} from '../lib/dom';
import { closeDialogs, onShow, openDialog } from '../shell';
import { openExport } from './export';

let entries: HistoryEntry[] = [];
let turn = 0;

/** Figures are missing while a run is still going, or when it failed. */
export const orDash = (value: number | null, format = formatNumber): string =>
  value === null ? '–' : format(value);
export const formatTags = (formats: string[]): string =>
  formats.map((format) => `<span class="tag n">${esc(format.toUpperCase())}</span>`).join(' ') ||
  '<span class="faint">chưa xuất</span>';

function renderTable(emptyText: string): void {
  const q = fold($<HTMLInputElement>('#hq').value);
  const rows = entries
    .filter(({ files }) => !q || fold(files.join(' ')).includes(q))
    .map(
      (entry) =>
        `<tr><td class="num">${formatDateTime(entry.createdAt)}</td><td>${entry.files.map(esc).join('<br>')}</td><td class="r num">${orDash(entry.rawRows)} → ${orDash(entry.cleanRows)}</td><td class="r num">${orDash(entry.revenue, formatMoney)}</td><td>${formatTags(entry.exportedFormats)}</td><td>${jobStatusTag(entry.status)}</td>
    <td style="text-align:right"><button class="btn sm" data-jv="${esc(entry.id)}">Xem</button> <button class="btn sm" data-jd="${esc(entry.id)}">Xóa</button></td></tr>`,
    );
  $('#histTbl').innerHTML =
    '<thead><tr><th>Thời gian</th><th>File</th><th class="r">Dòng thô → sạch</th><th class="r">Doanh thu</th><th>Đã xuất</th><th>Trạng thái</th><th></th></tr></thead><tbody>' +
    (rows.join('') || `<tr><td colspan="7" class="empty">${esc(emptyText)}</td></tr>`) +
    '</tbody>';
  $$('[data-jv]').forEach((button) => (button.onclick = () => openEntry(button.dataset.jv!)));
  $$<HTMLButtonElement>('[data-jd]').forEach((button) => (button.onclick = () => void remove(button)));
}

const renderEntries = (): void =>
  renderTable(
    entries.length
      ? 'Không tìm thấy file nào.'
      : 'Chưa có lần xử lý nào. Nhập file ở bước 1 để bắt đầu.',
  );

async function load(): Promise<void> {
  const mine = ++turn;
  if (!entries.length) renderTable('Đang tải…');
  try {
    const latest = await api.listMyJobs();
    if (mine !== turn) return;
    entries = latest;
    renderEntries();
  } catch (error) {
    if (mine !== turn) return;
    entries = [];
    renderTable(errorMessage(error));
  }
}

function openEntry(id: string): void {
  const entry = entries.find((candidate) => candidate.id === id)!;
  const { rawRows, cleanRows } = entry;
  const dropped =
    rawRows !== null && cleanRows !== null ? ` (loại ${formatNumber(rawRows - cleanRows)})` : '';
  $('#jobTitle').textContent = entry.files.join(', ');
  $('#jobBody').innerHTML = `<table><tbody>
   <tr><td class="muted">Thời gian</td><td>${formatDateTime(entry.createdAt)}</td></tr><tr><td class="muted">Dòng thô / sạch</td><td class="num">${orDash(rawRows)} / ${orDash(cleanRows)}${dropped}</td></tr>
   <tr><td class="muted">Doanh thu</td><td>${orDash(entry.revenue, formatMoney)}</td></tr><tr><td class="muted">Đã xuất</td><td>${formatTags(entry.exportedFormats)}</td></tr><tr><td class="muted">Trạng thái</td><td>${jobStatusTag(entry.status)}</td></tr></tbody></table>
   <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Đóng</button><button class="btn pri" id="reDl" ${entry.status === 'done' ? '' : 'disabled'}>Tải lại báo cáo</button></div>`;
  $('#reDl').onclick = () => {
    closeDialogs();
    openExport(id);
  };
  openDialog('mJob');
}

async function remove(button: HTMLButtonElement): Promise<void> {
  if (!confirm('Xóa lần xử lý này? Không hoàn tác được.')) return;
  button.disabled = true;
  try {
    await api.deleteJob(button.dataset.jd!);
    entries = entries.filter(({ id }) => id !== button.dataset.jd);
    renderEntries();
  } catch (error) {
    button.disabled = false;
    toast(errorMessage(error));
  }
}

/** Called after an export, which adds to the "Đã xuất" column. */
export function refreshHistory(): void {
  if ($('#vh').classList.contains('on')) void load();
}

export function resetHistory(): void {
  turn++;
  entries = [];
  $<HTMLInputElement>('#hq').value = '';
}

export function initHistory(): void {
  $('#hq').oninput = renderEntries;
  onShow('h', () => void load());
}
