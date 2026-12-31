import { api } from '../api';
import type { AnalysisFilter, CleanRow } from '../api/types';
import { ensureJob } from '../jobs';
import { $, $$, errorMessage, formatNumber, toast } from '../lib/dom';
import { chartSvgs, reportHtml, reportMarkdown, salesSql } from '../report';
import { currentFilter } from './analysis';

interface Format {
  id: string;
  name: string;
  note: string;
  /** Built in the browser. The server produces all the others. */
  local?: boolean;
}
const GROUPS: Record<string, Format[]> = {
  '#fmtData': [
    { id: 'xlsx', name: 'Excel', note: '.xlsx' },
    { id: 'csv', name: 'CSV', note: '.csv' },
    { id: 'json', name: 'JSON', note: '.json' },
    { id: 'sql', name: 'SQL', note: '.sql', local: true },
    { id: 'parquet', name: 'Parquet', note: '.parquet' },
  ],
  '#fmtRep': [
    { id: 'html', name: 'HTML', note: '.html' },
    { id: 'pdf', name: 'PDF', note: 'in từ trình duyệt', local: true },
    { id: 'md', name: 'Markdown', note: '.md', local: true },
    { id: 'docx', name: 'Word', note: '.docx' },
    { id: 'pptx', name: 'PowerPoint', note: '.pptx' },
  ],
  '#fmtImg': [
    { id: 'png', name: 'PNG', note: '4 biểu đồ' },
    { id: 'svg', name: 'SVG', note: '4 biểu đồ', local: true },
    { id: 'zip', name: 'ZIP', note: 'gói tất cả' },
  ],
};
const FORMATS = Object.values(GROUPS).flat();

const defaultChoice = (): Set<string> => new Set(['xlsx', 'html']);
let chosen = defaultChoice();
/** Set while exporting an earlier run from the history. Null means the run on screen. */
let pastJobId: string | null = null;

const input = (selector: string) => $<HTMLInputElement | HTMLSelectElement>(selector);

function renderFormats(): void {
  for (const [target, formats] of Object.entries(GROUPS)) {
    $(target).innerHTML = formats
      .map(
        ({ id, name, note }) =>
          `<label class="fmt${chosen.has(id) ? ' on' : ''}"><input type="checkbox" data-x="${id}" ${chosen.has(id) ? 'checked' : ''}><b>${name}</b><span>${note}</span></label>`,
      )
      .join('');
  }
  $$<HTMLInputElement>('[data-x]').forEach((box) => {
    box.onchange = () => {
      if (box.checked) chosen.add(box.dataset.x!);
      else chosen.delete(box.dataset.x!);
      renderFormats();
      // Drawing the list again drops the focus, which keyboard users need back.
      $(`[data-x="${box.dataset.x}"]`).focus();
    };
  });
  $('#selCount').textContent = `Đã chọn ${chosen.size} định dạng`;
  $<HTMLButtonElement>('#doExport').disabled = !chosen.size;
}

function setOpen(open: boolean): void {
  $('#drawer').classList.toggle('on', open);
  $('#scrim').classList.toggle('on', open);
}

export function openExport(jobId: string | null = null): void {
  pastJobId = jobId;
  // The filters on screen belong to another run, so an earlier one is exported whole.
  input('#oScope').value = jobId ? 'all' : 'filtered';
  input('#oScope').disabled = !!jobId;
  renderFormats();
  setOpen(true);
}

export function resetExport(): void {
  chosen = defaultChoice();
  setOpen(false);
}

/** Chrome silently drops downloads beyond about ten per second. */
const DOWNLOAD_GAP_MS = 150;

async function download(content: Blob, fileName: string): Promise<void> {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_GAP_MS));
}

/** Returns the text for the success message. */
async function exportAll(printWindow: Window | null): Promise<string> {
  const jobId = pastJobId ?? (await ensureJob()).id;
  const all = input('#oScope').value === 'all';
  const filter: Partial<AnalysisFilter> = all ? {} : currentFilter();
  const name = input('#oName').value.trim() || 'bao_cao';
  const stamp = new Date().toISOString().slice(0, 10);
  const base = { scope: all ? 'all' : 'filtered', ...filter, name };
  const save = (content: Blob, id: string): Promise<void> => download(content, `${name}_${stamp}.${id}`);
  const text = (content: string): Blob => new Blob([content], { type: 'text/plain;charset=utf-8' });

  const picked = FORMATS.filter(({ id }) => chosen.has(id));
  const [job, analysis] = await Promise.all([
    api.getJob(jobId),
    api.getAnalysis(jobId, filter),
  ]);

  const build: Record<string, () => Promise<void> | void> = {
    async sql() {
      const json = await api.exportJob(jobId, { ...base, format: 'json', as: 'sql' });
      const { rows } = JSON.parse(await json.text()) as { rows: CleanRow[] };
      await save(text(salesSql(rows)), 'sql');
    },
    md: () => save(text(reportMarkdown(analysis)), 'md'),
    async svg() {
      for (const [chart, svg] of chartSvgs(analysis)) {
        await download(new Blob([svg], { type: 'image/svg+xml' }), `${chart}.svg`);
      }
    },
    pdf() {
      if (!printWindow) {
        throw new Error('trình duyệt chặn cửa sổ mới, hãy cho phép popup để in PDF');
      }
      printWindow.document.write(reportHtml(analysis, job));
      printWindow.document.close();
      setTimeout(() => printWindow.print(), 400);
    },
  };

  for (const { id, local } of picked) {
    if (local) {
      await build[id]();
      continue;
    }
    const csv: Record<string, string> =
      id === 'csv' ? { sep: input('#oSep').value, bom: input('#oBom').value } : {};
    // The server packs the four PNG charts into one archive.
    await save(await api.exportJob(jobId, { ...base, ...csv, format: id }), id === 'png' ? 'png.zip' : id);
  }
  // The server records the formats it produced itself.
  const local = picked.filter((format) => format.local).map(({ id }) => id);
  if (local.length) await api.recordExports(jobId, local);
  return `Đã xuất ${picked.length} định dạng · ${formatNumber(all ? job.cleanRows : analysis.rows)} dòng`;
}

export function initExport(onExported: () => void): void {
  $('#exportBtn').onclick = () => openExport();
  $('#closeDr').onclick = $('#scrim').onclick = () => setOpen(false);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setOpen(false);
  });
  $('#doExport').onclick = async () => {
    const button = $<HTMLButtonElement>('#doExport');
    button.disabled = true;
    // Browsers only allow a new window while the click is still being handled.
    const printWindow = chosen.has('pdf') ? window.open('', '_blank') : null;
    try {
      toast(await exportAll(printWindow));
      setOpen(false);
      onExported();
    } catch (error) {
      printWindow?.close();
      toast(`Lỗi xuất: ${errorMessage(error)}`);
    } finally {
      button.disabled = !chosen.size;
    }
  };
}
