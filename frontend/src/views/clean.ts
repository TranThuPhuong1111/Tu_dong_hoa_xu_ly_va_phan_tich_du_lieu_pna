import { api } from '../api';
import type { CleanRow, Job, RuleId } from '../api/types';
import { COLUMN_LABELS } from '../columns';
import { currentRules, ensureJob, finishedJob, setRule } from '../jobs';
import { orDash } from '../labels';
import { $, $$, errorMessage, esc, formatNumber } from '../lib/dom';
import { onShow, show } from '../shell';

const PAGE_SIZE = 60;
const SEARCH_DELAY_MS = 250;

interface RuleInfo {
  id: RuleId | 'trim';
  title: string;
  hint: string;
  tone: 'ok' | 'warn' | 'bad';
}
export const RULES: RuleInfo[] = [
  { id: 'trim', title: 'Cắt khoảng trắng thừa', hint: '"  Online " → "Online"', tone: 'ok' },
  { id: 'vmap', title: 'Chuẩn hóa danh mục & kênh bán', hint: 'ONLINE, online → Online', tone: 'ok' },
  { id: 'missing', title: 'Bỏ dòng thiếu số lượng / đơn giá', hint: 'Không tính được doanh thu', tone: 'bad' },
  { id: 'fill', title: 'Điền mã KH trống = "KHÁCH LẺ"', hint: 'Giữ dòng, đánh dấu khách vãng lai', tone: 'warn' },
  { id: 'nonpos', title: 'Bỏ số lượng ≤ 0', hint: 'Trả hàng hoặc nhập sai', tone: 'bad' },
  { id: 'dedupe', title: 'Bỏ dòng trùng', hint: 'Khóa: mã đơn + sản phẩm', tone: 'bad' },
  {
    id: 'outlier',
    title: 'Loại ngoại lai khỏi phân tích',
    hint: 'Số lượng vượt Q3 + 3·IQR (vẫn giữ trong dữ liệu sạch, có cờ)',
    tone: 'warn',
  },
];
const isRuleOn = (id: RuleInfo['id']): boolean => id === 'trim' || currentRules()[id];

/** Counts requests, so an answer that arrives after a newer request is dropped. */
let turn = 0;
let searchTurn = 0;

function renderRules(job: Job | null): void {
  const rows = RULES.map(({ id, title, hint, tone }) => {
    const on = isRuleOn(id);
    const count = job?.ruleCounts[id] ?? 0;
    const value = !on ? 'tắt' : !job ? '…' : `${tone === 'bad' && count ? '−' : ''}${formatNumber(count)}`;
    return `<div class="rule"><label class="sw"><input type="checkbox" data-r="${id}" aria-label="${esc(title)}" ${on ? 'checked' : ''} ${id === 'trim' ? 'disabled' : ''}><span></span></label>
    <div><div>${esc(title)}</div><small>${esc(hint)}</small></div><span class="tag ${on && count ? tone : 'n'} num">${value}</span></div>`;
  });
  if (job?.ruleCounts.baddate) {
    rows.push(
      `<div class="rule"><span></span><div><div>Ngày không đọc được</div><small>Luôn loại</small></div><span class="tag bad num">−${formatNumber(job.ruleCounts.baddate)}</span></div>`,
    );
  }
  $('#rules').innerHTML = rows.join('');
  $('#ruleCount').textContent = `${RULES.filter(({ id }) => isRuleOn(id)).length}/${RULES.length} đang bật`;
  $$<HTMLInputElement>('[data-r]').forEach((box) => {
    box.onchange = () => void load(setRule(box.dataset.r as RuleId, box.checked));
  });
}

function renderSummary(job: Job): void {
  const kept = job.rawRows ? (job.cleanRows / job.rawRows) * 100 : 0;
  $('#fRaw').textContent = formatNumber(job.rawRows);
  $('#fDrop').textContent = formatNumber(job.rawRows - job.cleanRows);
  $('#fClean').textContent = formatNumber(job.cleanRows);
  $('#fPct').textContent = `Giữ lại ${kept.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% · ${formatNumber(job.ruleCounts.outlier)} dòng ngoại lai được gắn cờ`;
  $('#fBar').style.width = `${kept}%`;
  $('#diffs').innerHTML =
    job.diffs
      .map(
        ({ column, before, after, file }) =>
          `<tr><td>${COLUMN_LABELS[column]}</td><td>${esc(before)}</td><td>${esc(after)}</td><td class="faint">${esc(file)}</td></tr>`,
      )
      .join('') || '<tr><td colspan="4" class="faint">Không có giá trị nào phải sửa.</td></tr>';
}

function clearSummary(message: string): void {
  $('#fRaw').textContent = $('#fDrop').textContent = $('#fClean').textContent = '–';
  $('#fPct').textContent = message;
  $('#fBar').style.width = '0';
  $('#diffs').innerHTML = $('#cleanTbl').innerHTML = $('#cleanNote').textContent = '';
}

const isoToVietnamese = (date: string): string => date.split('-').reverse().join('/');
const TABLE: [label: string, cell: (row: CleanRow) => string, numeric?: boolean][] = [
  ['Ngày', (r) => isoToVietnamese(r.date)],
  ['Mã đơn', (r) => esc(r.order_id)],
  ['Chi nhánh', (r) => esc(r.branch)],
  ['Sản phẩm', (r) => esc(r.product)],
  ['Danh mục', (r) => esc(r.category)],
  [
    'Số lượng',
    (r) => `${r.outlier ? '<span class="tag warn">ngoại lai</span> ' : ''}${orDash(r.quantity)}`,
    true,
  ],
  ['Đơn giá', (r) => orDash(r.unit_price), true],
  ['Doanh thu', (r) => formatNumber(r.revenue), true],
  ['Kênh', (r) => esc(r.channel)],
];

async function loadRows(job: Job): Promise<void> {
  const mine = ++searchTurn;
  try {
    const q = $<HTMLInputElement>('#q').value.trim();
    const { total, rows } = await api.getCleanRows(job.id, { q, limit: PAGE_SIZE });
    if (mine !== searchTurn) return;
    const head = TABLE.map(([label, , numeric]) => `<th class="${numeric ? 'r' : ''}">${label}</th>`);
    const body = rows.map(
      (row) =>
        `<tr>${TABLE.map(([, cell, numeric]) => `<td class="${numeric ? 'r num' : ''}">${cell(row)}</td>`).join('')}</tr>`,
    );
    $('#cleanTbl').innerHTML = `<thead><tr>${head.join('')}</tr></thead><tbody>${body.join('')}</tbody>`;
    $('#cleanNote').textContent = `Hiển thị ${rows.length} / ${formatNumber(total)} dòng`;
  } catch (error) {
    if (mine === searchTurn) $('#cleanNote').textContent = errorMessage(error);
  }
}

async function load(work: Promise<Job>): Promise<void> {
  const mine = ++turn;
  searchTurn++;
  if (!finishedJob()) {
    renderRules(null);
    clearSummary('Đang xử lý…');
  }
  try {
    const job = await work;
    if (mine !== turn) return;
    renderRules(job);
    renderSummary(job);
    await loadRows(job);
  } catch (error) {
    if (mine === turn) clearSummary(errorMessage(error));
  }
}

export function initClean(): void {
  let timer: ReturnType<typeof setTimeout>;
  $('#q').oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const job = finishedJob();
      if (job) void loadRows(job);
    }, SEARCH_DELAY_MS);
  };
  $('#toAnalyze').onclick = () => show('3');
  onShow('2', () => void load(ensureJob()));
}
