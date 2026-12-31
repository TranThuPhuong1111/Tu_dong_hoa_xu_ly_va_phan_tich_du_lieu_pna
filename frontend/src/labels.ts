import type { JobStatus, TicketStatus, TicketType } from './api/types';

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
