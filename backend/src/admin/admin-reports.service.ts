import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AdminTicketsService,
  type AdminTicket,
} from './admin-tickets.service.js';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const AUDIT_LIMIT = 200;

export interface AdminStats {
  users: number;
  lockedUsers: number;
  activeUsers: number;
  jobs: number;
  rows: number;
  openTickets: number;
  newTickets: number;
  jobsByDay: { date: string; count: number }[];
  usersByMonth: { month: string; count: number }[];
  recentTickets: AdminTicket[];
}

export interface AdminJob {
  id: string;
  createdAt: Date;
  user: { id: string; name: string; email: string };
  files: string[];
  sizeBytes: number;
  rawRows: number | null;
  cleanRows: number | null;
  exportedFormats: string[];
  status: string;
}

export interface AuditEntry {
  id: string;
  createdAt: Date;
  actor: string | null;
  action: string;
  target: string;
}

/** Read-only screens. The columns admins may read are listed in docs/contract.md, section 3. */
@Injectable()
export class AdminReportsService {
  constructor(
    private readonly db: DataSource,
    private readonly tickets: AdminTicketsService,
  ) {}

  async stats(): Promise<AdminStats> {
    const [[totals], jobsByDay, usersByMonth, recentTickets] =
      await Promise.all([
        this.db.query(`
          SELECT u.*, j.*, t.*
          FROM (
            SELECT count(*)::int AS "users",
                   count(*) FILTER (WHERE status = 'locked')::int AS "lockedUsers",
                   count(*) FILTER (WHERE last_login_at > now() - interval '7 days')::int AS "activeUsers"
            FROM users WHERE role = 'user'
          ) u, (
            SELECT count(*)::int AS "jobs", coalesce(sum(raw_rows), 0)::float8 AS "rows" FROM jobs
          ) j, (
            SELECT count(*) FILTER (WHERE status <> 'resolved')::int AS "openTickets",
                   count(*) FILTER (WHERE status = 'new')::int AS "newTickets"
            FROM tickets
          ) t`),
        this.countByPeriod('day', 14, 'jobs'),
        this.countByPeriod('month', 6, `users WHERE role = 'user'`),
        this.tickets.listOpen(4),
      ]);
    return {
      ...totals,
      jobsByDay: jobsByDay.map(({ start, count }) => ({ date: start, count })),
      usersByMonth: usersByMonth.map(({ start, count }) => ({
        month: start.slice(0, 7),
        count,
      })),
      recentTickets,
    };
  }

  listJobs(): Promise<AdminJob[]> {
    return this.db.query(`
      SELECT j.id, j.created_at AS "createdAt",
             json_build_object('id', u.id, 'name', u.name, 'email', u.email) AS "user",
             f.names AS "files", f.size AS "sizeBytes",
             j.raw_rows AS "rawRows", j.clean_rows AS "cleanRows",
             j.exported_formats AS "exportedFormats", j.status
      FROM jobs j
      JOIN users u ON u.id = j.owner_id
      CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(files.original_name ORDER BY jf.position), '{}') AS names,
               coalesce(sum(files.size_bytes), 0)::float8 AS size
        FROM job_files jf JOIN files ON files.id = jf.file_id
        WHERE jf.job_id = j.id
      ) f
      ORDER BY j.created_at DESC`);
  }

  listAuditLogs(): Promise<AuditEntry[]> {
    return this.db.query(
      `SELECT a.id, a.created_at AS "createdAt", u.name AS "actor", a.action, a.target_label AS "target"
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC, a.id DESC LIMIT $1`,
      [AUDIT_LIMIT],
    );
  }

  /** Counts rows per calendar day or month in Vietnam, with zeros for the empty ones. Never pass user input. */
  private countByPeriod(
    unit: 'day' | 'month',
    length: number,
    source: string,
  ): Promise<{ start: string; count: number }[]> {
    return this.db.query(`
      SELECT to_char(p.start, 'YYYY-MM-DD') AS "start", count(r.start)::int AS "count"
      FROM generate_series(
        date_trunc('${unit}', now() AT TIME ZONE '${TIME_ZONE}') - interval '${length - 1} ${unit}',
        date_trunc('${unit}', now() AT TIME ZONE '${TIME_ZONE}'),
        interval '1 ${unit}'
      ) AS p(start)
      LEFT JOIN (
        SELECT date_trunc('${unit}', created_at AT TIME ZONE '${TIME_ZONE}') AS start FROM ${source}
      ) r ON r.start = p.start
      GROUP BY p.start ORDER BY p.start`);
  }
}
