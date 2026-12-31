import { api } from '../../api';
import type { AdminStats } from '../../api/types';
import { ticketStatusTag } from '../../labels';
import { $, $$, errorMessage, esc, formatDateTime, formatNumber } from '../../lib/dom';
import { onShow, show, type View } from '../../shell';
import { openTicket, setNewTicketCount } from './tickets';

const CONTENT = ['#aKpis', '#aFiles', '#aUsers', '#aRecent'];
let turn = 0;

const columnsHtml = (items: [label: string, value: number][]): string => {
  const max = Math.max(1, ...items.map(([, value]) => value));
  return items
    .map(
      ([label, value]) =>
        `<div class="c" title="${label}: ${value}"><span class="v">${value}</span><div class="b" style="height:${(value / max) * 82}%"></div><span>${label}</span></div>`,
    )
    .join('');
};

function render(stats: AdminStats): void {
  const active = Math.round((stats.activeUsers / (stats.users || 1)) * 100);
  const cards = [
    ['Người dùng', stats.users, `${formatNumber(stats.lockedUsers)} đã khóa`],
    ['Hoạt động 7 ngày', stats.activeUsers, `${active}% người dùng`],
    ['File đã xử lý', stats.jobs, `${formatNumber(stats.rows)} dòng dữ liệu`],
    ['Báo lỗi đang chờ', stats.openTickets, `${formatNumber(stats.newTickets)} mới`],
  ] as const;
  $('#a1Sub').textContent = `Cập nhật ${formatDateTime(new Date().toISOString())}`;
  $('#aKpis').innerHTML = cards
    .map(
      ([label, value, note]) =>
        `<div class="card kpi"><div class="l">${label}</div><div class="v num">${formatNumber(value)}</div><div class="s">${note}</div></div>`,
    )
    .join('');
  $('#aFiles').innerHTML = columnsHtml(
    stats.jobsByDay.map(({ date, count }) => {
      const [, month, day] = date.split('-').map(Number);
      return [`${day}/${month}`, count];
    }),
  );
  $('#aUsers').innerHTML = columnsHtml(
    stats.usersByMonth.map(({ month, count }) => [`T${Number(month.slice(5))}`, count]),
  );
  $('#aRecent').innerHTML =
    stats.recentTickets
      .map(
        (ticket) =>
          `<div class="tk" data-open="${esc(ticket.id)}"><div class="t">${esc(ticket.title)}</div><div class="m">${ticketStatusTag(ticket.status)}<span>${esc(ticket.user.name)}</span><span>${formatDateTime(ticket.createdAt)}</span></div></div>`,
      )
      .join('') || '<div class="empty">Không có báo lỗi nào đang chờ.</div>';
  $$('#aRecent [data-open]').forEach((el) => (el.onclick = () => openTicket(el.dataset.open!)));
  setNewTicketCount(stats.newTickets);
}

async function load(): Promise<void> {
  const mine = ++turn;
  if (!$('#aKpis').innerHTML) $('#a1Sub').textContent = 'Đang tải…';
  try {
    const stats = await api.adminStats();
    if (mine === turn) render(stats);
  } catch (error) {
    if (mine !== turn) return;
    resetAdminOverview();
    $('#a1Sub').textContent = errorMessage(error);
  }
}

export function resetAdminOverview(): void {
  turn++;
  CONTENT.forEach((id) => ($(id).innerHTML = ''));
}

export function initAdminOverview(): void {
  $$('[data-go]').forEach((el) => (el.onclick = () => show(el.dataset.go as View)));
  onShow('a1', () => void load());
}
