import type { Ticket } from './api/types';
import { esc, formatDateTime } from './lib/dom';

/** Messages of one ticket. `mine` tells which side of the conversation is the reader's. */
export function threadHtml(ticket: Ticket, mine: 'user' | 'admin'): string {
  const bubbles = ticket.messages.map(({ author, fromAdmin, body, createdAt }) => {
    const own = fromAdmin === (mine === 'admin');
    const badge = fromAdmin ? ' <span class="tag n" style="font-size:10px">Admin</span>' : '';
    return `<div class="bub${own ? ' me' : ''}"><div class="who">${esc(author)}${badge} · ${formatDateTime(createdAt)}</div>${esc(body)}</div>`;
  });
  const image = ticket.hasAttachment
    ? `<a href="/api/tickets/${encodeURIComponent(ticket.id)}/attachment" target="_blank" rel="noopener">Xem ảnh đính kèm</a>`
    : '';
  return bubbles.join('') + image;
}
