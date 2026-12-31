// Shapes follow docs/contract.md. Change that file first.

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

export type StandardColumn =
  | 'order_id'
  | 'date'
  | 'product'
  | 'category'
  | 'quantity'
  | 'unit_price'
  | 'customer_id'
  | 'channel';

/** Standard column -> index in `header`. */
export type ColumnMap = Partial<Record<StandardColumn, number>>;

export interface UploadedFile {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'csv' | 'xls';
  format: string;
  rows: number;
  junkRows: number;
  header: string[];
  preview: string[][];
  columnMap: ColumnMap;
  branch: string;
}

export interface JobFile {
  fileId: string;
  branch: string;
  columnMap: ColumnMap;
}

export type RuleId = 'vmap' | 'missing' | 'fill' | 'nonpos' | 'dedupe' | 'outlier';
export type Rules = Record<RuleId, boolean>;
export type JobStatus = 'queued' | 'running' | 'done' | 'error';

/** The figures are only there once `status` is `done`. */
export interface Job {
  id: string;
  status: JobStatus;
  errorMessage: string | null;
  rules: Rules;
  createdAt: string;
  files: { id: string; name: string; branch: string }[];
  rawRows: number;
  cleanRows: number;
  ruleCounts: Record<RuleId | 'trim' | 'baddate', number>;
  diffs: { column: StandardColumn; before: string; after: string; file: string }[];
}

export interface CleanRow {
  date: string;
  order_id: string;
  branch: string;
  product: string;
  category: string;
  /** Null when the cell is unreadable and the "missing" rule is off. */
  quantity: number | null;
  unit_price: number | null;
  revenue: number;
  customer_id: string;
  channel: string;
  source: string;
  outlier: boolean;
}

export interface AnalysisFilter {
  from: string;
  branch: string;
  category: string;
  channel: string;
}

export interface NamedRevenue {
  name: string;
  revenue: number;
}

export interface Analysis {
  rows: number;
  fileCount: number;
  outliersExcluded: boolean;
  filterOptions: { months: string[]; branches: string[]; categories: string[]; channels: string[] };
  kpi: {
    revenue: number;
    orders: number;
    units: number;
    averageOrder: number;
    customers: number;
    top20Share: number;
  };
  months: string[];
  revenueByMonth: { branch: string; values: number[] }[];
  revenueByCategory: NamedRevenue[];
  topProducts: NamedRevenue[];
  channelsByBranch: { branch: string; values: Record<string, number> }[];
  insights: string[];
}

export interface HistoryEntry {
  id: string;
  createdAt: string;
  files: string[];
  rawRows: number | null;
  cleanRows: number | null;
  revenue: number | null;
  exportedFormats: string[];
  status: JobStatus;
}

export type TicketType = 'file' | 'export' | 'ui' | 'suggestion' | 'other';
export type TicketStatus = 'new' | 'in_progress' | 'resolved';

export interface Ticket {
  id: string;
  number: number;
  type: TicketType;
  title: string;
  status: TicketStatus;
  context: string;
  hasAttachment: boolean;
  hasUnreadReply: boolean;
  createdAt: string;
  messages: { author: string; fromAdmin: boolean; body: string; createdAt: string }[];
}

export interface AdminTicket extends Ticket {
  user: { name: string; email: string };
}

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

export interface AdminUser extends User {
  status: 'active' | 'locked';
  provider: 'password' | 'google';
  createdAt: string;
  lastLoginAt: string | null;
  jobCount: number;
}

/** Metadata only. Admins never get revenue, column mappings or file contents. */
export interface AdminJob extends Omit<HistoryEntry, 'revenue'> {
  user: { id: string; name: string; email: string };
  sizeBytes: number;
}

export type AuditAction =
  | 'register'
  | 'login'
  | 'logout'
  | 'password_reset'
  | 'login_blocked'
  | 'access_denied'
  | 'job_create'
  | 'job_delete'
  | 'ticket_create'
  | 'user_lock'
  | 'user_unlock'
  | 'user_role'
  | 'ticket_status'
  | 'ticket_reply';

export interface AuditEntry {
  id: string;
  createdAt: string;
  /** Null when the person was not signed in. */
  actor: string | null;
  action: AuditAction;
  target: string;
}

/** `message` is Vietnamese text meant to be shown to the user as is. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Api {
  me(): Promise<User | null>;
  login(input: { identifier: string; password: string; remember: boolean }): Promise<User>;
  loginWithGoogle(): Promise<User>;
  register(input: { name: string; email: string; password: string }): Promise<User>;
  logout(): Promise<void>;
  forgotPassword(input: { email: string }): Promise<void>;
  resetPassword(input: { token: string; password: string }): Promise<void>;

  uploadFile(file: File): Promise<UploadedFile>;
  deleteFile(id: string): Promise<void>;

  createJob(input: { files: JobFile[]; rules: Rules }): Promise<{ id: string }>;
  updateJobRules(id: string, rules: Rules): Promise<void>;
  getJob(id: string): Promise<Job>;
  getCleanRows(id: string, query: { q: string; limit: number }): Promise<{ total: number; rows: CleanRow[] }>;
  getAnalysis(id: string, filter: Partial<AnalysisFilter>): Promise<Analysis>;
  /** `query` holds `format`, `scope`, `name` and the rest of the export parameters. */
  exportJob(id: string, query: Record<string, string>): Promise<Blob>;
  recordExports(id: string, formats: string[]): Promise<void>;
  listMyJobs(): Promise<HistoryEntry[]>;
  deleteJob(id: string): Promise<void>;

  /** Fields: `type`, `title`, `body`, `context`, `attachment`. */
  createTicket(form: FormData): Promise<Ticket>;
  listTickets(): Promise<Ticket[]>;
  markTicketSeen(id: string): Promise<void>;

  adminStats(): Promise<AdminStats>;
  adminListUsers(): Promise<AdminUser[]>;
  adminUpdateUser(id: string, change: Partial<Pick<AdminUser, 'status' | 'role'>>): Promise<AdminUser>;
  adminListJobs(): Promise<AdminJob[]>;
  adminListTickets(): Promise<AdminTicket[]>;
  adminUpdateTicket(id: string, change: { status?: TicketStatus; reply?: string }): Promise<AdminTicket>;
  adminAuditLog(): Promise<AuditEntry[]>;
}
