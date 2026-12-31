import { api } from '../../api';
import type { AuditEntry } from '../../api/types';
import { AUDIT_ACTION } from '../../labels';
import { $, errorMessage, esc, formatDateTime } from '../../lib/dom';
import { onShow } from '../../shell';

let turn = 0;

function render(entries: AuditEntry[], emptyText: string): void {
  const rows = entries.map(
    ({ createdAt, actor, action, target }) =>
      `<tr><td class="num">${formatDateTime(createdAt)}</td><td>${esc(actor ?? 'Chưa đăng nhập')}</td><td>${esc(AUDIT_ACTION[action] ?? action)}</td><td class="faint">${esc(target)}</td></tr>`,
  );
  $('#auditTbl').innerHTML =
    '<thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th></tr></thead><tbody>' +
    (rows.join('') || `<tr><td colspan="4" class="empty">${esc(emptyText)}</td></tr>`) +
    '</tbody>';
}

async function load(): Promise<void> {
  const mine = ++turn;
  render([], 'Đang tải…');
  try {
    const entries = await api.adminAuditLog();
    if (mine === turn) render(entries, 'Chưa có hoạt động nào.');
  } catch (error) {
    if (mine === turn) render([], errorMessage(error));
  }
}

export function initAdminAudit(): void {
  onShow('a5', () => void load());
}
