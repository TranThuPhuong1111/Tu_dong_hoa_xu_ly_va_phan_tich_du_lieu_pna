import type { Analysis, CleanRow, Job } from './api/types';
import { barSvg, branchSeries, channelShares, lineSvg, stackSvg } from './charts';
import { esc, formatMoney, formatNumber } from './lib/dom';
import { insightHtml } from './views/analysis';
import { RULES } from './views/clean';

// The formats the browser builds itself: PDF (through the print dialog), SQL, Markdown and SVG.

export const chartSvgs = (analysis: Analysis): [fileName: string, svg: string][] => [
  ['doanh_thu_theo_thang', lineSvg(analysis.months, branchSeries(analysis))],
  ['danh_muc', barSvg(analysis.revenueByCategory)],
  ['top_san_pham', barSvg(analysis.topProducts)],
  ['kenh_ban', stackSvg(channelShares(analysis))],
];

const revenueByBranch = (analysis: Analysis): [string, number][] =>
  analysis.revenueByMonth
    .map(({ branch, values }): [string, number] => [branch, values.reduce((a, b) => a + b, 0)])
    .sort((a, b) => b[1] - a[1]);

export function reportHtml(analysis: Analysis, job: Job): string {
  const { kpi } = analysis;
  const table = (head: string[], rows: string[][]): string => {
    const line = (tag: string, cells: string[]) =>
      `<tr>${cells.map((cell, i) => `<${tag}${i ? ' class="r"' : ''}>${esc(cell)}</${tag}>`).join('')}</tr>`;
    return `<table>${line('th', head)}${rows.map((row) => line('td', row)).join('')}</table>`;
  };
  const cleaning = [
    ['Dòng thô', formatNumber(job.rawRows)],
    ...RULES.filter(({ id }) => id === 'trim' || job.rules[id]).map(({ id, title }) => [
      title,
      formatNumber(job.ruleCounts[id]),
    ]),
    ['Dòng sạch', formatNumber(job.cleanRows)],
  ];
  return `<!DOCTYPE html><html lang="vi"><meta charset="utf-8"><title>Báo cáo doanh thu</title><style>body{font-family:system-ui,Segoe UI,sans-serif;color:#16181d;max-width:900px;margin:32px auto;padding:0 20px}
  h1{margin:0}.s{color:#5f6672}.k{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.k div{border:1px solid #e3e6eb;border-radius:10px;padding:10px 12px;color:#5f6672;font-size:13px}.k b{display:block;font-size:20px;color:#16181d}
  table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0 18px}td,th{border-bottom:1px solid #eef0f3;padding:6px 8px;text-align:left}th{background:#f8f9fb}.r{text-align:right}svg{width:100%;height:auto;margin:6px 0 16px}
  @media print{body{margin:0}svg,table{break-inside:avoid}}</style>
  <h1>Báo cáo doanh thu</h1><p class="s">Tạo ${new Date().toLocaleString('vi-VN')} · ${formatNumber(analysis.rows)} dòng · ${analysis.fileCount} file nguồn</p>
  <div class="k"><div><b>${formatMoney(kpi.revenue)}</b>Doanh thu</div><div><b>${formatNumber(kpi.orders)}</b>Số đơn</div><div><b>${formatMoney(kpi.averageOrder)}</b>TB / đơn</div><div><b>${formatNumber(kpi.customers)}</b>Khách hàng</div></div>
  <h2>Nhận định</h2><ul>${analysis.insights.map((text) => `<li>${insightHtml(text)}</li>`).join('')}</ul>
  <h2>Biểu đồ</h2>${chartSvgs(analysis).map(([, svg]) => svg).join('')}
  <h2>Theo chi nhánh</h2>${table(
    ['Chi nhánh', 'Doanh thu', 'Tỷ trọng'],
    revenueByBranch(analysis).map(([branch, revenue]) => [
      branch,
      formatNumber(revenue),
      `${((revenue / (kpi.revenue || 1)) * 100).toFixed(1)}%`,
    ]),
  )}
  <h2>Top sản phẩm</h2>${table(
    ['Sản phẩm', 'Doanh thu'],
    analysis.topProducts.map(({ name, revenue }) => [name, formatNumber(revenue)]),
  )}
  <h2>Nhật ký làm sạch</h2>${table(['Bước', 'Số dòng'], cleaning)}</html>`;
}

export function reportMarkdown(analysis: Analysis): string {
  const { kpi } = analysis;
  const table = (head: [string, string], rows: [string, number][]): string =>
    [
      `| ${head.join(' | ')} |`,
      '|---|---:|',
      ...rows.map(([name, value]) => `| ${name.replace(/\|/g, '\\|')} | ${formatNumber(value)} |`),
    ].join('\n');
  return `# Báo cáo doanh thu

${table(['Chỉ số', 'Giá trị'], [
  ['Doanh thu', kpi.revenue],
  ['Số đơn', kpi.orders],
  ['TB/đơn', kpi.averageOrder],
])}

## Nhận định

${analysis.insights.map((text) => `- ${text}`).join('\n')}

## Theo chi nhánh

${table(['Chi nhánh', 'Doanh thu'], revenueByBranch(analysis))}

## Top sản phẩm

${table(['Sản phẩm', 'Doanh thu'], analysis.topProducts.map((p): [string, number] => [p.name, p.revenue]))}
`;
}

const SQL_COLUMNS: [keyof CleanRow, string][] = [
  ['date', 'DATE'],
  ['order_id', 'TEXT'],
  ['branch', 'TEXT'],
  ['product', 'TEXT'],
  ['category', 'TEXT'],
  ['quantity', 'INT'],
  ['unit_price', 'BIGINT'],
  ['revenue', 'BIGINT'],
  ['customer_id', 'TEXT'],
  ['channel', 'TEXT'],
  ['source', 'TEXT'],
  ['outlier', 'BOOLEAN'],
];

export function salesSql(rows: CleanRow[]): string {
  const literal = (value: string | number | boolean | null): string =>
    typeof value === 'string' ? `'${value.replace(/'/g, "''")}'` : String(value).toUpperCase();
  const columns = SQL_COLUMNS.map((column) => column.join(' ')).join(', ');
  const inserts = rows.map(
    (row) => `INSERT INTO sales VALUES (${SQL_COLUMNS.map(([key]) => literal(row[key])).join(', ')});`,
  );
  return [`CREATE TABLE IF NOT EXISTS sales (${columns});`, ...inserts].join('\n');
}
