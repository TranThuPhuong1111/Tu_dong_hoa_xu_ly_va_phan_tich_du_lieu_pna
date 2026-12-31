import { api } from '../../api';
import type { AdminJob, AdminUser } from '../../api/types';
import { formatTags, jobStatusTag, orDash, rowCounts } from '../../labels';
import { $, $$, errorMessage, esc, fold, formatDateTime, formatSize } from '../../lib/dom';
import { onShow, openDialog, show } from '../../shell';

let jobs: AdminJob[] = [];
let owners: Pick<AdminUser, 'id' | 'name'>[] = [];
let userId = '';
let turn = 0;

function renderOwners(): void {
  const select = $<HTMLSelectElement>('#fUser');
  select.innerHTML =
    '<option value="">Tất cả người dùng</option>' +
    owners.map(({ id, name }) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  select.value = userId;
}

function renderTable(emptyText = 'Không có file.'): void {
  const q = fold($<HTMLInputElement>('#fq').value);
  const rows = jobs
    .filter(
      (job) =>
        (!userId || job.user.id === userId) && (!q || fold(job.files.join(' ')).includes(q)),
    )
    .map(
      (job) =>
        `<tr><td class="num">${formatDateTime(job.createdAt)}</td><td>${esc(job.user.name)}</td><td>${job.files.map(esc).join('<br>')}</td><td class="r num">${formatSize(job.sizeBytes)}</td><td class="r num">${orDash(job.rawRows)} → ${orDash(job.cleanRows)}</td><td>${formatTags(job.exportedFormats)}</td><td>${jobStatusTag(job.status)}</td><td><button class="btn sm" data-ja="${esc(job.id)}">Chi tiết</button></td></tr>`,
    );
  $('#fileTbl').innerHTML =
    '<thead><tr><th>Thời gian</th><th>Người dùng</th><th>File</th><th class="r">Dung lượng</th><th class="r">Dòng thô → sạch</th><th>Đã xuất</th><th>Trạng thái</th><th></th></tr></thead><tbody>' +
    (rows.join('') || `<tr><td colspan="8" class="empty">${esc(emptyText)}</td></tr>`) +
    '</tbody>';
  $$('[data-ja]').forEach((button) => (button.onclick = () => openJob(button.dataset.ja!)));
}

function openJob(id: string): void {
  const job = jobs.find((candidate) => candidate.id === id)!;
  $('#jobTitle').textContent = job.files.join(', ');
  $('#jobBody').innerHTML = `<table><tbody><tr><td class="muted">Người dùng</td><td>${esc(job.user.name)} · ${esc(job.user.email)}</td></tr>
   <tr><td class="muted">Thời gian</td><td>${formatDateTime(job.createdAt)}</td></tr><tr><td class="muted">Dung lượng</td><td class="num">${formatSize(job.sizeBytes)}</td></tr><tr><td class="muted">Dòng thô / sạch</td><td class="num">${rowCounts(job)}</td></tr>
   <tr><td class="muted">Đã xuất</td><td>${formatTags(job.exportedFormats)}</td></tr><tr><td class="muted">Trạng thái</td><td>${jobStatusTag(job.status)}</td></tr></tbody></table>
   <div class="callout" style="margin-top:12px">Admin chỉ xem thông tin tóm tắt, không mở được nội dung file.</div>`;
  openDialog('mJob');
}

async function load(): Promise<void> {
  const mine = ++turn;
  if (!jobs.length) renderTable('Đang tải…');
  try {
    const [latest, users] = await Promise.all([api.adminListJobs(), api.adminListUsers()]);
    if (mine !== turn) return;
    jobs = latest;
    // Someone promoted to admin still has the files from before.
    owners = users.filter(
      (user) => user.role === 'user' || latest.some((job) => job.user.id === user.id),
    );
    renderOwners();
    renderTable();
  } catch (error) {
    if (mine !== turn) return;
    jobs = [];
    renderTable(errorMessage(error));
  }
}

export function openFilesOf(id: string): void {
  userId = id;
  $<HTMLInputElement>('#fq').value = '';
  renderOwners();
  show('a3');
}

export function resetAdminFiles(): void {
  turn++;
  jobs = [];
  owners = [];
  userId = '';
  $<HTMLInputElement>('#fq').value = '';
  renderOwners();
}

export function initAdminFiles(): void {
  const select = $<HTMLSelectElement>('#fUser');
  select.onchange = () => {
    userId = select.value;
    renderTable();
  };
  $('#fq').oninput = () => renderTable();
  onShow('a3', () => void load());
}
