import { api } from '../../api';
import type { AdminTicket, TicketStatus } from '../../api/types';
import { TICKET_STATUS, TICKET_TYPE, ticketStatusTag } from '../../labels';
import { $, $$, errorMessage, esc, formatDateTime, toast } from '../../lib/dom';
import { onShow, show } from '../../shell';
import { threadHtml } from '../../ticket-thread';

let tickets: AdminTicket[] = [];
let selectedId = '';
let turn = 0;

export function setNewTicketCount(count: number): void {
  $('#cntAdmin').hidden = !count;
  $('#cntAdmin').textContent = String(count);
}

function renderList(emptyText = 'Không có báo lỗi.'): void {
  const status = $<HTMLSelectElement>('#tStatus').value;
  $('#adTickets').innerHTML =
    tickets
      .filter((ticket) => !status || ticket.status === status)
      .map(
        (ticket) =>
          `<div class="tk${ticket.id === selectedId ? ' sel' : ''}" data-t="${esc(ticket.id)}"><div class="t">${esc(ticket.title)}</div><div class="m">${ticketStatusTag(ticket.status)}<span>T${ticket.number}</span><span>${esc(ticket.user.name)}</span><span>${formatDateTime(ticket.createdAt)}</span></div></div>`,
      )
      .join('') || `<div class="empty">${esc(emptyText)}</div>`;
  $$('#adTickets .tk').forEach((el) => {
    el.onclick = () => {
      if (el.dataset.t === selectedId) return;
      selectedId = el.dataset.t!;
      renderList();
      renderDetail();
    };
  });
}

function renderDetail(draft = ''): void {
  const ticket = tickets.find(({ id }) => id === selectedId);
  if (!ticket) {
    $('#adDetail').innerHTML =
      '<div class="empty">Chọn một báo lỗi ở danh sách bên trái.</div>';
    return;
  }
  const options = Object.entries(TICKET_STATUS).map(
    ([value, [label]]) =>
      `<option value="${value}" ${value === ticket.status ? 'selected' : ''}>${label}</option>`,
  );
  $('#adDetail').innerHTML = `<div class="ch"><div><h3>${esc(ticket.title)}</h3><div class="faint" style="font-size:12px">T${ticket.number} · ${TICKET_TYPE[ticket.type]} · ${esc(ticket.user.name)} (${esc(ticket.user.email)})</div></div>
     <select id="tkSt" class="mapsel" aria-label="Trạng thái" style="max-width:none;padding:5px 8px">${options.join('')}</select></div>
    ${ticket.context ? `<div class="callout" style="margin:12px 18px 0">Thông tin kỹ thuật: ${esc(ticket.context)}</div>` : ''}
    <div class="thread">${threadHtml(ticket, 'admin')}</div>
    <div style="padding:0 18px 18px"><div class="fld" style="margin-top:0"><label for="reply">Phản hồi</label><textarea id="reply" rows="3" placeholder="Nhập phản hồi cho người dùng…">${esc(draft)}</textarea></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><button class="btn" id="rpResolve">Gửi &amp; đánh dấu đã giải quyết</button><button class="btn pri" id="rpSend">Gửi phản hồi</button></div></div>`;

  const reply = $<HTMLTextAreaElement>('#reply');
  const status = $<HTMLSelectElement>('#tkSt');
  status.onchange = () => void update(ticket, { status: status.value as TicketStatus });
  $('#rpSend').onclick = () => {
    const text = reply.value.trim();
    if (text) void update(ticket, { reply: text });
  };
  $('#rpResolve').onclick = () => {
    const text = reply.value.trim();
    void update(ticket, { status: 'resolved', ...(text && { reply: text }) });
  };
}

async function update(
  ticket: AdminTicket,
  change: { status?: TicketStatus; reply?: string },
): Promise<void> {
  const controls = $$<HTMLButtonElement>('#rpSend, #rpResolve, #tkSt');
  controls.forEach((el) => (el.disabled = true));
  // Keeps a reply being typed when only the status changes, or when sending fails.
  const typed = (): string => $<HTMLTextAreaElement>('#reply').value;
  try {
    const updated = await api.adminUpdateTicket(ticket.id, change);
    tickets = tickets.map((t) => (t.id === updated.id ? updated : t));
    setNewTicketCount(tickets.filter((t) => t.status === 'new').length);
    toast(change.reply ? `Đã gửi phản hồi cho ${ticket.user.name}` : 'Đã đổi trạng thái báo lỗi');
    renderList();
    if (selectedId === ticket.id) renderDetail(change.reply ? '' : typed());
  } catch (error) {
    toast(errorMessage(error));
    if (selectedId === ticket.id) renderDetail(typed());
  }
}

async function load(): Promise<void> {
  const mine = ++turn;
  if (!tickets.length) renderList('Đang tải…');
  try {
    const latest = await api.adminListTickets();
    if (mine !== turn) return;
    tickets = latest;
    setNewTicketCount(tickets.filter((t) => t.status === 'new').length);
    renderList();
  } catch (error) {
    if (mine !== turn) return;
    tickets = [];
    renderList(errorMessage(error));
  }
  renderDetail();
}

export function openTicket(id: string): void {
  selectedId = id;
  $<HTMLSelectElement>('#tStatus').value = '';
  show('a4');
}

export function resetAdminTickets(): void {
  turn++;
  tickets = [];
  selectedId = '';
  $<HTMLSelectElement>('#tStatus').value = '';
  setNewTicketCount(0);
  renderDetail();
}

export function initAdminTickets(): void {
  $('#tStatus').onchange = () => renderList();
  onShow('a4', () => void load());
}
