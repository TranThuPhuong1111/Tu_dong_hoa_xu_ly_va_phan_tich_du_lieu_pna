import { randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import type { AuthUser } from '../auth/decorators.js';
import { StorageService, ticketKey } from '../storage/storage.service.js';
import type { CreateTicketDto, TicketStatus } from './dto.js';

export interface Ticket {
  id: string;
  number: number;
  type: string;
  title: string;
  status: TicketStatus;
  context: string;
  hasAttachment: boolean;
  hasUnreadReply: boolean;
  createdAt: Date;
  messages: {
    author: string;
    fromAdmin: boolean;
    body: string;
    createdAt: string;
  }[];
}

/** Selects a `Ticket` from `tickets t`. */
// Anyone but the ticket's owner is an admin, which stays true if that admin is later demoted.
export const TICKET_COLUMNS = `
  t.id, t.number, t.type, t.title, t.status, t.context,
  t.attachment_key IS NOT NULL AS "hasAttachment",
  t.has_unread_reply AS "hasUnreadReply",
  t.created_at AS "createdAt",
  (SELECT coalesce(json_agg(json_build_object(
            'author', coalesce(a.name, 'Quản trị viên'),
            'fromAdmin', m.author_id IS DISTINCT FROM t.owner_id,
            'body', m.body,
            'createdAt', to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ) ORDER BY m.created_at), '[]')
   FROM ticket_messages m LEFT JOIN users a ON a.id = m.author_id
   WHERE m.ticket_id = t.id) AS "messages"`;

/** Goes by the content, since names and types sent by a browser can be made up. No SVG: it can run scripts. */
function imageType(content: Buffer): string | null {
  const starts = (hex: string, at = 0) =>
    content.subarray(at, at + hex.length / 2).toString('hex') === hex;
  if (starts('89504e470d0a1a0a')) return 'image/png';
  if (starts('ffd8ff')) return 'image/jpeg';
  if (starts('52494646') && starts('57454250', 8)) return 'image/webp';
  return null;
}

@Injectable()
export class TicketsService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async create(
    user: AuthUser,
    { type, title, body, context }: CreateTicketDto,
    image?: Buffer,
    ip?: string,
  ): Promise<Ticket> {
    if (image && !imageType(image)) {
      throw new UnsupportedMediaTypeException(
        'Chỉ nhận ảnh PNG, JPEG hoặc WebP.',
      );
    }
    const key = image ? ticketKey(user.id, randomUUID()) : null;
    if (key) await this.storage.write(key, image!);
    let ticket: Ticket;
    try {
      ticket = await this.db.transaction(async (tx) => {
        const [{ id }]: [{ id: string }] = await tx.query(
          `INSERT INTO tickets (owner_id, type, title, context, attachment_key)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [user.id, type, title, context, key],
        );
        await tx.query(
          `INSERT INTO ticket_messages (ticket_id, author_id, body) VALUES ($1, $2, $3)`,
          [id, user.id, body],
        );
        const [created]: Ticket[] = await tx.query(
          `SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1`,
          [id],
        );
        return created;
      });
    } catch (error) {
      if (key) await this.storage.remove(key);
      throw error;
    }
    await this.audit.log(user.id, 'ticket_create', {
      targetType: 'ticket',
      targetId: ticket.id,
      targetLabel: `T${ticket.number}`,
      ip,
    });
    return ticket;
  }

  list(ownerId: string): Promise<Ticket[]> {
    return this.db.query(
      `SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.owner_id = $1 ORDER BY t.created_at DESC`,
      [ownerId],
    );
  }

  async markSeen(ownerId: string, id: string): Promise<void> {
    const [, changed]: [unknown, number] = await this.db.query(
      `UPDATE tickets SET has_unread_reply = false WHERE id = $1 AND owner_id = $2`,
      [id, ownerId],
    );
    if (!changed) throw new NotFoundException('Không tìm thấy báo lỗi.');
  }

  /** The person who sent it attached it for the admins to look at. */
  async attachment(
    user: AuthUser,
    id: string,
  ): Promise<{ content: Buffer; type: string }> {
    const [ticket]: { attachment_key: string }[] = await this.db.query(
      `SELECT attachment_key FROM tickets
       WHERE id = $1 AND (owner_id = $2 OR $3) AND attachment_key IS NOT NULL`,
      [id, user.id, user.role === 'admin'],
    );
    // The image itself may be missing after restoring a database backup.
    const content =
      ticket &&
      (await this.storage.read(ticket.attachment_key).catch(() => null));
    if (!content) throw new NotFoundException('Không tìm thấy ảnh.');
    return { content, type: imageType(content) ?? 'application/octet-stream' };
  }
}
