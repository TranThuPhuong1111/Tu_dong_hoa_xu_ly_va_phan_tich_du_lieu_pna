import type { AuditAction, JobStatus, TicketStatus, TicketType } from './api/types';
import { esc, formatNumber } from './lib/dom';

type Tone = 'ok' | 'warn' | 'bad' | 'n';

const JOB_STATUS: Record<JobStatus, [string, Tone]> = {
  queued: ['Đang chờ', 'n'],
  running: ['Đang xử lý', 'warn'],
  done: ['Hoàn tất', 'ok'],
  error: ['Lỗi', 'bad'],
};
export const TICKET_STATUS: Record<TicketStatus, [string, Tone]> = {
  new: ['Mới', 'bad'],
  in_progress: ['Đang xử lý', 'warn'],
  resolved: ['Đã giải quyết', 'ok'],
};
export const TICKET_TYPE: Record<TicketType, string> = {
  file: 'Lỗi đọc / xử lý file',
  export: 'Lỗi xuất báo cáo',
  ui: 'Lỗi giao diện',
  suggestion: 'Góp ý tính năng',
  other: 'Khác',
};

const tag = ([label, tone]: [string, Tone]): string => `<span class="tag ${tone}">${label}</span>`;
export const jobStatusTag = (status: JobStatus): string => tag(JOB_STATUS[status]);
export const ticketStatusTag = (status: TicketStatus): string => tag(TICKET_STATUS[status]);

export const AUDIT_ACTION: Record<AuditAction, string> = {
  register: 'Đăng ký tài khoản',
  login: 'Đăng nhập',
  logout: 'Đăng xuất',
  password_reset: 'Đặt lại mật khẩu',
  login_blocked: 'Tạm khóa đăng nhập',
  access_denied: 'Bị từ chối truy cập',
  job_create: 'Xử lý file',
  job_delete: 'Xóa lịch sử',
  ticket_create: 'Gửi báo lỗi',
  user_lock: 'Khóa tài khoản',
  user_unlock: 'Mở khóa tài khoản',
  user_role: 'Đổi vai trò',
  ticket_status: 'Đổi trạng thái báo lỗi',
  ticket_reply: 'Phản hồi báo lỗi',
};

/** Figures are missing while a run is still going, or when it failed. */
export const orDash = (value: number | null, format = formatNumber): string =>
  value === null ? '–' : format(value);

export const rowCounts = (job: { rawRows: number | null; cleanRows: number | null }): string => {
  const { rawRows, cleanRows } = job;
  const dropped =
    rawRows !== null && cleanRows !== null ? ` (loại ${formatNumber(rawRows - cleanRows)})` : '';
  return `${orDash(rawRows)} / ${orDash(cleanRows)}${dropped}`;
};

export const formatTags = (formats: string[]): string =>
  formats.map((format) => `<span class="tag n">${esc(format.toUpperCase())}</span>`).join(' ') ||
  '<span class="faint">chưa xuất</span>';
