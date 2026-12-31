import type { Analysis, NamedRevenue } from './api/types';
import { esc, formatMoney, formatMonth, formatNumber, formatPercent } from './lib/dom';

// Drawings ported from the approved HTML. Each chart is a plain SVG string, so the exported report
// can reuse it, plus a function that puts it on the page and adds the hover tooltip.

const PALETTE = [
  '#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647',
];
export const channelColor = (index: number): string => PALETTE[3 + (index % 5)];

export interface Series {
  name: string;
  color: string;
  values: number[];
}
export interface ChannelShare {
  branch: string;
  values: number[];
}

/** Colors follow the full list of branches, so filtering never recolors a branch. */
export const branchSeries = (analysis: Analysis): Series[] =>
  analysis.revenueByMonth.map(({ branch, values }) => ({
    name: branch,
    color: PALETTE[Math.max(0, analysis.filterOptions.branches.indexOf(branch)) % PALETTE.length],
    values,
  }));

export const channelNames = (analysis: Analysis): string[] => {
  const used = new Set(analysis.channelsByBranch.flatMap(({ values }) => Object.keys(values)));
  return analysis.filterOptions.channels.filter((channel) => used.has(channel));
};
export const channelShares = (analysis: Analysis): ChannelShare[] => {
  const channels = channelNames(analysis);
  return analysis.channelsByBranch.map(({ branch, values }) => ({
    branch,
    values: channels.map((channel) => values[channel] ?? 0),
  }));
};

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

const frame = (width: number, height: number, content: string, label: string): string =>
  `<svg viewBox="0 0 ${width} ${height}" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,Segoe UI,sans-serif" role="img" aria-label="${label}"><rect width="${width}" height="${height}" fill="#fff"/>${content}</svg>`;

function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1.5, 2, 3, 5].find((candidate) => value / power <= candidate) ?? 10;
  return step * power;
}

const LINE = { width: 720, height: 260, left: 56, top: 14, bottom: 28 };
const lineScale = (months: string[], series: Series[]) => {
  const right = series.length > 1 ? 78 : 16;
  const plotWidth = LINE.width - LINE.left - right;
  const plotHeight = LINE.height - LINE.top - LINE.bottom;
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const step = plotWidth / Math.max(months.length - 1, 1);
  return {
    right,
    plotWidth,
    plotHeight,
    max,
    step,
    x: (index: number) => LINE.left + index * step,
    y: (value: number) => LINE.top + (1 - value / max) * plotHeight,
  };
};

export function lineSvg(months: string[], series: Series[]): string {
  const { right, plotWidth, plotHeight, max, x, y } = lineScale(months, series);
  let g = '';
  for (let k = 0; k <= 4; k++) {
    const value = (max * k) / 4;
    g += `<line x1="${LINE.left}" x2="${LINE.width - right}" y1="${y(value)}" y2="${y(value)}" stroke="#eef0f3"/><text x="${LINE.left - 8}" y="${y(value) + 4}" text-anchor="end" font-size="11" fill="#5f6672">${formatMoney(value)}</text>`;
  }
  const every = Math.ceil(months.length / 12);
  months.forEach((month, i) => {
    if (i % every) return;
    g += `<text x="${x(i)}" y="${LINE.height - 8}" text-anchor="middle" font-size="11" fill="#5f6672">${month.slice(5)}/${month.slice(2, 4)}</text>`;
  });
  for (const { color, values } of series) {
    g += `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
    g += values
      .map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${color}" stroke="#fff" stroke-width="1.5"/>`)
      .join('');
  }
  if (series.length > 1) {
    const ends = series
      .map(({ name, values }) => ({ name, y: y(values.at(-1) ?? 0) }))
      .sort((a, b) => a.y - b.y);
    ends.forEach((end, i) => {
      // Keeps the names readable where lines end close together.
      if (i > 0) end.y = Math.max(end.y, ends[i - 1].y + 14);
      g += `<text x="${x(months.length - 1) + 8}" y="${end.y + 4}" font-size="11" fill="#16181d">${esc(end.name)}</text>`;
    });
  }
  g += `<line class="xh" y1="${LINE.top}" y2="${LINE.height - LINE.bottom}" stroke="#9aa1ab" stroke-dasharray="3 3" visibility="hidden"/><rect class="hit" x="${LINE.left - 10}" y="${LINE.top}" width="${plotWidth + 20}" height="${plotHeight}" fill="transparent"/>`;
  return frame(LINE.width, LINE.height, g, 'Doanh thu theo tháng');
}

export function barSvg(items: NamedRevenue[]): string {
  const [width, bar, gap, top, left, right] = [520, 24, 12, 6, 128, 70];
  const max = Math.max(1, ...items.map((item) => item.revenue));
  const g = items.map(({ name, revenue }, i) => {
    const y = top + i * (bar + gap);
    const length = Math.max(4, ((width - left - right) * revenue) / max);
    const label = name.length > 18 ? `${name.slice(0, 17)}…` : name;
    return `<text x="${left - 10}" y="${y + bar / 2 + 4}" text-anchor="end" font-size="12" fill="#16181d">${esc(label)}</text>
    <path d="M${left},${y} h${length - 4} a4,4 0 0 1 4,4 v${bar - 8} a4,4 0 0 1 -4,4 h-${length - 4} z" fill="${PALETTE[0]}"/>
    <text x="${left + length + 6}" y="${y + bar / 2 + 4}" font-size="12" fill="#5f6672">${formatMoney(revenue)}</text>
    <rect class="hb" data-i="${i}" x="0" y="${y - gap / 2}" width="${width}" height="${bar + gap}" fill="transparent"/>`;
  });
  return frame(width, top + items.length * (bar + gap), g.join(''), 'Biểu đồ thanh');
}

export function stackSvg(rows: ChannelShare[]): string {
  const [width, bar, gap, left, right, top] = [1100, 26, 14, 110, 10, 4];
  let g = '';
  rows.forEach(({ branch, values }, i) => {
    const total = sum(values) || 1;
    const y = top + i * (bar + gap);
    let x = left;
    g += `<text x="${left - 10}" y="${y + bar / 2 + 4}" text-anchor="end" font-size="13" fill="#16181d">${esc(branch)}</text>`;
    values.forEach((value, j) => {
      const length = ((width - left - right) * value) / total;
      if (length <= 0) return;
      g += `<rect class="hs" data-i="${i}" data-j="${j}" x="${x}" y="${y}" width="${Math.max(0, length - 2)}" height="${bar}" rx="3" fill="${channelColor(j)}"/>`;
      if (length > 44) {
        g += `<text x="${x + length / 2}" y="${y + bar / 2 + 4}" text-anchor="middle" font-size="12" fill="#16181d" pointer-events="none">${Math.round((value / total) * 100)}%</text>`;
      }
      x += length;
    });
  });
  return frame(width, top + rows.length * (bar + gap), g, 'Cơ cấu kênh bán');
}

function addTooltip(el: HTMLElement) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  el.append(tip);
  return {
    show(html: string, x: number, y: number): void {
      tip.innerHTML = html;
      tip.style.display = 'block';
      tip.style.left = `${Math.min(Math.max(4, x + 14), el.clientWidth - tip.offsetWidth - 4)}px`;
      tip.style.top = `${Math.max(0, y - 10)}px`;
    },
    hide(): void {
      tip.style.display = 'none';
    },
  };
}
const tipRow = (label: string, value: string): string =>
  `<div class="rw"><span>${label}</span><b class="num">${value}</b></div>`;

/** Shows a tooltip at the pointer over every element matching `selector`. */
function followPointer(el: HTMLElement, selector: string, content: (hit: HTMLElement) => string): void {
  const tip = addTooltip(el);
  el.querySelectorAll<HTMLElement>(selector).forEach((hit) => {
    hit.onmousemove = (e) => {
      const box = el.getBoundingClientRect();
      tip.show(content(hit), e.clientX - box.left, e.clientY - box.top);
    };
    hit.onmouseleave = tip.hide;
  });
}

export function drawLines(el: HTMLElement, months: string[], series: Series[]): void {
  el.innerHTML = lineSvg(months, series);
  const { step, x } = lineScale(months, series);
  const tip = addTooltip(el);
  const svg = el.querySelector('svg')!;
  const cursor = svg.querySelector('.xh')!;
  const hit = svg.querySelector<HTMLElement>('.hit')!;
  hit.onmousemove = (e) => {
    const box = svg.getBoundingClientRect();
    const position = ((e.clientX - box.left) * LINE.width) / box.width - LINE.left;
    const i = Math.max(0, Math.min(months.length - 1, Math.round(position / step)));
    cursor.setAttribute('x1', String(x(i)));
    cursor.setAttribute('x2', String(x(i)));
    cursor.setAttribute('visibility', 'visible');
    const rows = series.map(({ name, color, values }) =>
      tipRow(`<i style="background:${color}"></i>${esc(name)}`, formatMoney(values[i])),
    );
    tip.show(
      `<b>Tháng ${formatMonth(months[i])}</b>${rows.join('')}`,
      (x(i) * box.width) / LINE.width + 18,
      10,
    );
  };
  hit.onmouseleave = () => {
    tip.hide();
    cursor.setAttribute('visibility', 'hidden');
  };
}

export function drawBars(el: HTMLElement, items: NamedRevenue[], withShare: boolean): void {
  el.innerHTML = barSvg(items);
  const total = sum(items.map((item) => item.revenue));
  followPointer(el, '.hb', (hit) => {
    const { name, revenue } = items[Number(hit.dataset.i)];
    const share = withShare ? tipRow('Tỷ trọng', `${formatPercent((revenue / total) * 100)}%`) : '';
    return `<b>${esc(name)}</b>${tipRow('Doanh thu', formatNumber(revenue))}${share}`;
  });
}

export function drawStacks(el: HTMLElement, rows: ChannelShare[], channels: string[]): void {
  el.innerHTML = stackSvg(rows);
  followPointer(el, '.hs', (hit) => {
    const { branch, values } = rows[Number(hit.dataset.i)];
    const j = Number(hit.dataset.j);
    return `<b>${esc(branch)} · ${esc(channels[j])}</b>${tipRow('Doanh thu', formatMoney(values[j]))}${tipRow('Tỷ trọng', `${formatPercent((values[j] / sum(values)) * 100)}%`)}`;
  });
}
