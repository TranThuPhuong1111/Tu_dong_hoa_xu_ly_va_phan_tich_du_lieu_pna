import { api } from '../api';
import type { StandardColumn, UploadedFile } from '../api/types';
import { COLUMN_LABELS, missingColumns, STANDARD_COLUMNS } from '../columns';
import { finishedJob, resetJob, setJobFiles } from '../jobs';
import { $, $$, errorMessage, esc, formatNumber, toast } from '../lib/dom';
import { show } from '../shell';

const ACCEPTED = /\.(csv|txt|xlsx|xls)$/i;
const SAMPLES = ['ban_hang_HaNoi_2026.csv', 'Sales_HCM_2026.xlsx', 'DaNang_sales.xlsx'];
const DELETE_ICON =
  '<svg class="i" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

let files: UploadedFile[] = [];
let selected = 0;
/** Bumped on logout, so an upload still in flight cannot land in the next user's session. */
let session = 0;
/** Batches still uploading. The next step waits for them, or it would process only part of the files. */
let uploading = 0;

const labels = (columns: StandardColumn[]): string =>
  columns.map((column) => COLUMN_LABELS[column]).join(', ');

async function addFiles(list: File[]): Promise<void> {
  const current = session;
  const accepted = list.filter((file) => ACCEPTED.test(file.name));
  if (accepted.length < list.length) {
    toast(`Bỏ qua ${list.length - accepted.length} file không phải .csv, .xlsx, .xls`);
  }
  uploading++;
  render();
  for (const file of accepted) {
    $('#fileSum').textContent = `Đang đọc ${file.name}…`;
    try {
      const uploaded = await api.uploadFile(file);
      if (current !== session) return;
      // Uploading the same name again replaces the earlier file.
      const replaced = files.find((f) => f.name === uploaded.name);
      files = [...files.filter((f) => f !== replaced), uploaded];
      selected = files.length - 1;
      render();
      if (replaced) {
        toast(`Đã thay file ${file.name} cũ`);
        // The new file is already in place, so a failed cleanup is not a read error.
        api.deleteFile(replaced.id).catch((error) => toast(errorMessage(error)));
      }
    } catch (error) {
      if (current !== session) return;
      toast(`Không đọc được ${file.name}: ${errorMessage(error)}`);
    }
  }
  uploading--;
  render();
}

async function removeFile(index: number): Promise<void> {
  const [removed] = files.splice(index, 1);
  if (index < selected) selected--;
  selected = Math.max(0, Math.min(selected, files.length - 1));
  render();
  try {
    await api.deleteFile(removed.id);
  } catch (error) {
    toast(errorMessage(error));
  }
}

async function addSamples(): Promise<void> {
  const current = session;
  const button = $<HTMLButtonElement>('#demoBtn');
  button.disabled = true;
  try {
    const samples = await Promise.all(
      SAMPLES.map(async (name) => {
        const res = await fetch(`/samples/${name}`);
        if (!res.ok) throw new Error(`Không tải được file mẫu ${name}`);
        return new File([await res.blob()], name);
      }),
    );
    if (current !== session) return;
    await addFiles(samples);
    if (current !== session) return;
    selected = 0;
    render();
    if (SAMPLES.every((name) => files.some((file) => file.name === name))) {
      toast('Đã nạp 3 file mẫu (dữ liệu giả lập)');
    }
  } catch (error) {
    toast(errorMessage(error));
  } finally {
    button.disabled = false;
  }
}

function fileRow(file: UploadedFile, index: number): string {
  const missing = missingColumns(file.columnMap);
  const problem = missing.length
    ? `Thiếu ${labels(missing)}`
    : file.rows
      ? ''
      : 'Không có dòng dữ liệu';
  return `<li class="fi${index === selected ? ' sel' : ''}" data-i="${index}">
      <div class="ft ${file.kind}">${file.kind === 'xls' ? 'XLS' : 'CSV'}</div>
      <div style="min-width:0"><div class="nm">${esc(file.name)}</div>
        <div class="meta"><span>${esc(file.format)}</span><span>·</span><span class="num">${formatNumber(file.rows)} dòng</span>
        ${problem ? `<span class="tag bad">${problem}</span>` : '<span class="tag ok">✓ Đủ cột</span>'}
        ${file.junkRows ? `<span class="tag warn">Bỏ ${file.junkRows} dòng rác</span>` : ''}</div></div>
      <input value="${esc(file.branch)}" data-b="${index}" title="Chi nhánh" aria-label="Chi nhánh của ${esc(file.name)}">
      <button class="x" data-del="${index}" title="Bỏ file" aria-label="Bỏ file ${esc(file.name)}">${DELETE_ICON}</button></li>`;
}

function renderList(): void {
  const list = $('#flist');
  if (!files.length) {
    list.innerHTML =
      '<li class="empty">Chưa có file nào.<br><span class="faint" style="font-size:12px">Thả file vào ô bên trái hoặc thử dữ liệu mẫu.</span></li>';
    return;
  }
  list.innerHTML = files.map(fileRow).join('');
  $$('#flist .fi').forEach((row) => {
    row.onclick = () => {
      selected = Number(row.dataset.i);
      render();
    };
  });
  $$<HTMLInputElement>('#flist [data-b]').forEach((field) => {
    field.onclick = (e) => e.stopPropagation();
    field.oninput = () => {
      files[Number(field.dataset.b)].branch = field.value;
      syncJob();
    };
  });
  $$('#flist [data-del]').forEach((button) => {
    button.onclick = (e) => {
      e.stopPropagation();
      void removeFile(Number(button.dataset.del));
    };
  });
}

function renderPreview(): void {
  const file = files[selected];
  $('#mapCard').style.display = file ? 'block' : 'none';
  if (!file) return;

  const missing = missingColumns(file.columnMap);
  const mapped = STANDARD_COLUMNS.filter((column) => file.columnMap[column] !== undefined);
  $('#pvTitle').textContent = `Xem trước · ${file.name}`;
  $('#mapStat').innerHTML = missing.length
    ? `<span class="tag bad">Chưa gán: ${labels(missing)}</span>`
    : `<span class="tag ok">✓ Đã gán ${mapped.length}/${STANDARD_COLUMNS.length} cột chuẩn</span>`;

  const headerCell = (name: string, index: number): string => {
    const current = mapped.find((column) => file.columnMap[column] === index);
    const options = STANDARD_COLUMNS.map(
      (column) =>
        `<option value="${column}" ${column === current ? 'selected' : ''}>${COLUMN_LABELS[column]}</option>`,
    ).join('');
    return `<th><select class="mapsel${current ? '' : ' miss'}" data-j="${index}" aria-label="Cột chuẩn cho ${esc(name)}"><option value="">— bỏ qua —</option>${options}</select><span style="display:block;margin-top:4px">${esc(name)}</span></th>`;
  };
  const bodyRow = (row: string[]): string =>
    `<tr>${file.header
      .map((_, index) => {
        const value = (row[index] ?? '').trim();
        return `<td>${value ? esc(value) : '<span class="faint">trống</span>'}</td>`;
      })
      .join('')}</tr>`;
  $('#pvTbl').innerHTML =
    `<thead><tr>${file.header.map(headerCell).join('')}</tr></thead><tbody>${file.preview.map(bodyRow).join('')}</tbody>`;

  $$<HTMLSelectElement>('#pvTbl .mapsel').forEach((select) => {
    select.onchange = () => {
      const index = Number(select.dataset.j);
      const column = select.value as StandardColumn | '';
      // One column holds one standard field: drop whatever this column was mapped to before.
      for (const key of STANDARD_COLUMNS) {
        if (file.columnMap[key] === index) delete file.columnMap[key];
      }
      if (column) file.columnMap[column] = index;
      render();
    };
  });
}

/** Any change to the files, branches or mappings means the data has to be processed again. */
function syncJob(): void {
  setJobFiles(
    files.map(({ id, branch, columnMap }) => ({
      fileId: id,
      branch: branch.trim() || 'Không rõ',
      columnMap,
    })),
  );
  renderSideSummary();
}

export function renderSideSummary(): void {
  const total = files.reduce((sum, file) => sum + file.rows, 0);
  const job = finishedJob();
  const clean = job ? ` · <b>${formatNumber(job.cleanRows)}</b> sạch` : '';
  $('#sideFiles').innerHTML = files.length ? `<b>${files.length}</b> file đã nhập` : 'Chưa có file';
  $('#sideRows').innerHTML = files.length ? `<b>${formatNumber(total)}</b> dòng thô${clean}` : '';
}

export const importedFileNames = (): string[] => files.map((file) => file.name);

function render(): void {
  renderList();
  renderPreview();
  syncJob();
  const total = files.reduce((sum, file) => sum + file.rows, 0);
  const ready =
    !uploading &&
    files.length > 0 &&
    files.every((f) => f.rows > 0 && !missingColumns(f.columnMap).length);
  $('#fileSum').textContent = files.length
    ? `${files.length} file · ${formatNumber(total)} dòng`
    : '';
  $<HTMLButtonElement>('#toClean').disabled = !ready;
  $<HTMLButtonElement>('#exportBtn').disabled = !ready;
  $$<HTMLButtonElement>('.st[data-v="2"], .st[data-v="3"]').forEach((el) => (el.disabled = !ready));
}

export function clearImport(): void {
  session++;
  uploading = 0;
  files = [];
  selected = 0;
  resetJob();
  render();
}

export function initImport(): void {
  const dropZone = $('#drop');
  const picker = $<HTMLInputElement>('#fileIn');
  picker.onchange = () => {
    void addFiles([...picker.files!]);
    picker.value = '';
  };
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      dropZone.classList.toggle('over', type === 'dragenter' || type === 'dragover');
    });
  }
  dropZone.addEventListener('drop', (e) => void addFiles([...e.dataTransfer!.files]));
  $('#demoBtn').onclick = (e) => {
    e.preventDefault(); // The button sits inside the picker's <label>.
    void addSamples();
  };
  $('#toClean').onclick = () => show('2');
  render();
}
