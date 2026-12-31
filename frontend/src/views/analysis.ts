import { api } from '../api';
import type { Analysis, AnalysisFilter } from '../api/types';
import {
  branchSeries,
  channelColor,
  channelNames,
  channelShares,
  drawBars,
  drawLines,
  drawStacks,
} from '../charts';
import { ensureJob } from '../jobs';
import { $, $$, errorMessage, esc, formatMoney, formatMonth, formatNumber } from '../lib/dom';
import { onShow } from '../shell';

const noFilter = (): AnalysisFilter => ({ from: '', branch: '', category: '', channel: '' });
const CHARTS = ['#cLine', '#cCat', '#cTop', '#cCh'];

let filter = noFilter();
let filteredJobId = '';
let turn = 0;

export const currentFilter = (): AnalysisFilter => filter;
export const resetFilter = (): void => {
  filter = noFilter();
};

/** The server sends plain text where only `**…**` means bold. */
export const insightHtml = (text: string): string =>
  esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

function renderFilters({ months, branches, categories, channels }: Analysis['filterOptions']): void {
  const select = (key: keyof AnalysisFilter, all: string, options: [string, string][]): string =>
    `<select data-f="${key}" aria-label="${all}"><option value="">${all}</option>${options
      .map(
        ([value, label]) =>
          `<option value="${esc(value)}" ${filter[key] === value ? 'selected' : ''}>${esc(label)}</option>`,
      )
      .join('')}</select>`;
  const same = (values: string[]) => values.map((value): [string, string] => [value, value]);
  const periods = [3, 6]
    .filter((n) => months.length > n)
    .map((n): [string, string] => [months[months.length - n], `${n} tháng gần nhất`]);

  $('#filters').innerHTML =
    select('from', 'Toàn bộ thời gian', periods) +
    select('branch', 'Tất cả chi nhánh', same(branches)) +
    select('category', 'Tất cả danh mục', same(categories)) +
    select('channel', 'Tất cả kênh', same(channels)) +
    (Object.values(filter).some(Boolean)
      ? '<button class="btn ghost sm" id="clrF">Xóa lọc</button>'
      : '');
  $$<HTMLSelectElement>('[data-f]').forEach((el) => {
    el.onchange = () => {
      filter = { ...filter, [el.dataset.f!]: el.value };
      void load();
    };
  });
  const clear = document.getElementById('clrF');
  if (clear) {
    clear.onclick = () => {
      resetFilter();
      void load();
    };
  }
}

function renderKpis({ kpi }: Analysis): void {
  const cards = [
    ['Doanh thu', formatMoney(kpi.revenue), 'VND'],
    ['Số đơn hàng', formatNumber(kpi.orders), `${formatNumber(kpi.units)} sản phẩm`],
    ['Giá trị TB / đơn', formatMoney(kpi.averageOrder), 'VND'],
    [
      'Khách hàng có mã',
      formatNumber(kpi.customers),
      `top 20% tạo ${Math.round(kpi.top20Share)}% doanh thu`,
    ],
  ];
  $('#kpis').innerHTML = cards
    .map(
      ([label, value, note]) =>
        `<div class="card kpi"><div class="l">${label}</div><div class="v num">${value}</div><div class="s">${note}</div></div>`,
    )
    .join('');
}

function clearCharts(message: string): void {
  CHARTS.forEach((id) => ($(id).innerHTML = `<div class="empty">${esc(message)}</div>`));
  $('#ins').innerHTML = $('#lgLine').innerHTML = $('#lgCh').innerHTML = '';
}

function renderCharts(analysis: Analysis): void {
  const series = branchSeries(analysis);
  const channels = channelNames(analysis);
  $('#ins').innerHTML = analysis.insights
    .map((text, i) => `<li><span class="b">${i + 1}</span><span>${insightHtml(text)}</span></li>`)
    .join('');
  $('#lgLine').innerHTML =
    series.length > 1
      ? series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')
      : '';
  $('#lgCh').innerHTML = channels
    .map((name, i) => `<span><i class="sq" style="background:${channelColor(i)}"></i>${esc(name)}</span>`)
    .join('');
  drawLines($('#cLine'), analysis.months, series);
  drawBars($('#cCat'), analysis.revenueByCategory, true);
  drawBars($('#cTop'), analysis.topProducts, false);
  drawStacks($('#cCh'), channelShares(analysis), channels);
}

function render(analysis: Analysis): void {
  const { rows, fileCount, months, outliersExcluded } = analysis;
  const period = months.length ? `${formatMonth(months[0])} – ${formatMonth(months.at(-1)!)}` : '';
  $('#anaSub').textContent = [
    `${formatNumber(rows)} dòng`,
    `${fileCount} file`,
    period,
    outliersExcluded ? 'đã loại ngoại lai' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  renderFilters(analysis.filterOptions);
  renderKpis(analysis);
  if (rows) renderCharts(analysis);
  else clearCharts('Không có dữ liệu với bộ lọc này.');
}

async function load(): Promise<void> {
  const mine = ++turn;
  $('#anaSub').textContent = 'Đang phân tích…';
  try {
    const job = await ensureJob();
    if (mine !== turn) return;
    // Filter values come from one job's data and mean nothing for another.
    if (job.id !== filteredJobId) resetFilter();
    filteredJobId = job.id;
    const analysis = await api.getAnalysis(job.id, filter);
    if (mine === turn) render(analysis);
  } catch (error) {
    if (mine !== turn) return;
    $('#anaSub').textContent = '';
    $('#filters').innerHTML = $('#kpis').innerHTML = '';
    clearCharts(errorMessage(error));
  }
}

export function initAnalysis(): void {
  onShow('3', () => void load());
}
