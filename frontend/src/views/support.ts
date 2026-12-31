import { api } from '../api';
import type { Ticket } from '../api/types';
import { TICKET_TYPE, ticketStatusTag } from '../labels';
import { $, $$, errorMessage, esc, formatDateTime, toast } from '../lib/dom';
import { lastStepName, onShow } from '../shell';
import { threadHtml } from '../ticket-thread';
import { importedFileNames } from './import';

let tickets: Ticket[] = [];
let turn = 0;

function renderBadge(): void {
  const unread = tickets.filter((ticket) => ticket.hasUnreadReply).length;
  $('#cntUser').hidden = !unread;
  $('#cntUser').textContent = String(unread);
}

function renderTickets(emptyText = 'Bạn chưa gửi báo lỗi nào.'): void {
  $('#myTkCount').textContent = `${tickets.length} báo lỗi`;
  $('#myTickets').innerHTML =
    tickets
      .map(
        (ticket) =>
          `<details class="tk" ${ticket.hasUnreadReply ? 'open' : ''} data-t="${esc(ticket.id)}"><summary style="list-style:none"><div class="t">${esc(ticket.title)} ${ticket.hasUnreadReply ? '<span class="tag ok">Có phản hồi mới</span>' : ''}</div>
      <div class="m">${ticketStatusTag(ticket.status)}<span>T${ticket.number}</span><span>${TICKET_TYPE[ticket.type]}</span><span>${formatDateTime(ticket.createdAt)}</span></div></summary><div class="thread" style="padding:12px 0 4px">${threadHtml(ticket, 'user')}</div></details>`,
      )
      .join('') || `<div class="empty">${esc(emptyText)}</div>`;
  $$<HTMLDetailsElement>('#myTickets details').forEach((el) => {
    // Fires for tickets drawn open too, which is how an unread reply becomes read.
    el.ontoggle = () => {
      if (el.open) void markSeen(el.dataset.t!);
    };
  });
}

async function markSeen(id: string): Promise<void> {
  const ticket = tickets.find((candidate) => candidate.id === id);
  if (!ticket?.hasUnreadReply) return;
  ticket.hasUnreadReply = false;
  renderBadge();
  // If this fails, the reply simply shows up as new again next time.
  await api.markTicketSeen(id).catch(() => {});
}

async function fetchTickets(): Promise<boolean> {
  const mine = ++turn;
  const latest = await api.listTickets();
  if (mine !== turn) return false;
  tickets = latest;
  renderBadge();
  return true;
}

async function load(): Promise<void> {
  if (!tickets.length) renderTickets('Đang tải…');
  try {
    if (await fetchTickets()) renderTickets();
  } catch (error) {
    tickets = [];
    renderTickets(errorMessage(error));
  }
}

/** The badge is a courtesy, so a failure here stays silent. */
export const loadSupportBadge = (): void => void fetchTickets().catch(() => {});

export function resetSupport(): void {
  turn++;
  tickets = [];
  $<HTMLFormElement>('#tkForm').reset();
  renderBadge();
}

function technicalContext(): string {
  // Edge also calls itself Chrome, so it has to be looked for first.
  const agent = navigator.userAgent;
  const browser = /(Edg)\/(\d+)/.exec(agent) ?? /(Firefox|Chrome|Safari)\/(\d+)/.exec(agent);
  const browserName = browser ? `${browser[1].replace('Edg', 'Edge')} ${browser[2]}` : '';
  return [lastStepName(), browserName, importedFileNames().join(', ')].filter(Boolean).join(' · ');
}

async function send(button: HTMLButtonElement): Promise<void> {
  const field = (id: string) => $<HTMLInputElement>(id);
  const title = field('#tkTitle').value.trim();
  const body = field('#tkBody').value.trim();
  $('#fTkTitle').classList.toggle('bad', !title);
  $('#fTkBody').classList.toggle('bad', !body);
  if (!title || !body) return;

  const form = new FormData();
  form.append('type', field('#tkType').value);
  form.append('title', title);
  form.append('body', body);
  form.append('context', field('#tkCtx').checked ? technicalContext() : '');
  const image = field('#tkImg').files?.[0];
  if (image) form.append('attachment', image);

  button.disabled = true;
  try {
    const { number } = await api.createTicket(form);
    $<HTMLFormElement>('#tkForm').reset();
    toast(`Đã gửi báo lỗi T${number}`);
    await load();
  } catch (error) {
    toast(errorMessage(error));
  } finally {
    button.disabled = false;
  }
}

export function initSupport(): void {
  $('#tkForm').onsubmit = (e) => {
    e.preventDefault();
    void send($<HTMLButtonElement>('#tkForm [type=submit]'));
  };
  onShow('s', () => void load());
}
