import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import type { AuthUser } from '../auth/decorators.js';
import {
  TICKET_STATUS_LABELS,
  type TicketStatus,
  type UpdateTicketDto,
} from './dto.js';

export interface AdminTicket {
  id: string;
  number: number;
  type: string;
  title: string;
  status: TicketStatus;
  context: string;
  hasAttachment: boolean;
  hasUnreadReply: boolean;
  createdAt: Date;
  user: { name: string; email: string };
  messages: {
    author: string;
    fromAdmin: boolean;
    body: string;
    createdAt: string;
  }[];
}

// Anyone but the ticket's owner is an admin, which stays true if that admin is later demoted.
const SELECT_TICKETS = `
  SELECT t.id, t.number, t.type, t.title, t.status, t.context,
         t.attachment_key IS NOT NULL AS "hasAttachment",
         t.has_unread_reply AS "hasUnreadReply",
         t.created_at AS "createdAt",
         json_build_object('name', u.name, 'email', u.email) AS "user",
         (SELECT coalesce(json_agg(json_build_object(
                   'author', coalesce(a.name, 'Quản trị viên'),
                   'fromAdmin', m.author_id IS DISTINCT FROM t.owner_id,
                   'body', m.body,
                   'createdAt', to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                 ) ORDER BY m.created_at), '[]')
          FROM ticket_messages m LEFT JOIN users a ON a.id = m.author_id
          WHERE m.ticket_id = t.id) AS "messages"
  FROM tickets t JOIN users u ON u.id = t.owner_id`;

@Injectable()
export class AdminTicketsService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<AdminTicket[]> {
    return this.db.query(`${SELECT_TICKETS} ORDER BY t.created_at DESC`);
  }

  listOpen(limit: number): Promise<AdminTicket[]> {
    return this.db.query(
      `${SELECT_TICKETS} WHERE t.status <> 'resolved' ORDER BY t.created_at DESC LIMIT $1`,
      [limit],
    );
  }

  async update(
    actor: AuthUser,
    id: string,
    { status, reply }: UpdateTicketDto,
    ip?: string,
  ): Promise<AdminTicket> {
    if (!status && !reply) {
      throw new BadRequestException('Chưa có thay đổi nào.');
    }

    const { previous, ticket } = await this.db.transaction(async (tx) => {
      const [row]: { status: TicketStatus }[] = await tx.query(
        `SELECT status FROM tickets WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!row) throw new NotFoundException('Không tìm thấy báo lỗi.');

      const next =
        status ?? (row.status === 'new' ? 'in_progress' : row.status);
      await tx.query(
        `UPDATE tickets SET status = $2, has_unread_reply = has_unread_reply OR $3, updated_at = now()
         WHERE id = $1`,
        [id, next, !!reply],
      );
      if (reply) {
        await tx.query(
          `INSERT INTO ticket_messages (ticket_id, author_id, body) VALUES ($1, $2, $3)`,
          [id, actor.id, reply],
        );
      }
      const [ticket]: AdminTicket[] = await tx.query(
        `${SELECT_TICKETS} WHERE t.id = $1`,
        [id],
      );
      return { previous: row.status, ticket };
    });

    const target = { targetType: 'ticket', targetId: id, ip };
    const code = `T${ticket.number}`;
    if (reply) {
      await this.audit.log(actor.id, 'ticket_reply', {
        ...target,
        targetLabel: code,
      });
    }
    if (ticket.status !== previous) {
      await this.audit.log(actor.id, 'ticket_status', {
        ...target,
        targetLabel: `${code} → ${TICKET_STATUS_LABELS[ticket.status]}`,
      });
    }
    return ticket;
  }
}
