import { ApiError, type Api, type User } from './types';

/** Fired when the server no longer knows the session. */
export const SESSION_EXPIRED = 'session-expired';

async function send(method: string, path: string, body?: object): Promise<Response> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Vui lòng thử lại.');
  }
  if (res.ok) return res;

  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event(SESSION_EXPIRED));
  }
  // Below 500 the API explains itself in Vietnamese. Above that the text is not meant for users.
  const message = res.status < 500 && (await res.json().catch(() => null))?.message;
  // NestJS's own answer for a route that does not exist.
  if (/^Cannot [A-Z]+ /.test(message || '')) {
    throw new ApiError(res.status, 'Máy chủ chưa có chức năng này.');
  }
  throw new ApiError(res.status, message || 'Máy chủ gặp lỗi. Vui lòng thử lại.');
}

const getJson = async <T>(path: string): Promise<T> => (await send('GET', path)).json();
const postJson = async <T>(path: string, body: object): Promise<T> =>
  (await send('POST', path, body)).json();
const patchJson = async <T>(path: string, body: object): Promise<T> =>
  (await send('PATCH', path, body)).json();
const run = async (method: string, path: string, body?: object): Promise<void> => {
  await send(method, path, body);
};

/** Leaves out empty values, which the API treats as "no filter". */
const query = (values: object): string =>
  new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '')).toString();

const notReady = async (): Promise<never> => {
  throw new ApiError(501, 'Chức năng này đang được xây dựng.');
};

export const httpApi: Api = {
  async me() {
    try {
      return await getJson<User>('/auth/me');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  login: (input) => postJson('/auth/login', input),
  register: (input) => postJson('/auth/register', input),
  logout: () => run('POST', '/auth/logout'),
  loginWithGoogle: notReady, // Task 1.6
  forgotPassword: (input) => run('POST', '/auth/forgot-password', input),
  resetPassword: (input) => run('POST', '/auth/reset-password', input),

  uploadFile: (file) => {
    const form = new FormData();
    form.append('file', file);
    return postJson('/files', form);
  },
  deleteFile: (id) => run('DELETE', `/files/${id}`),

  createJob: (input) => postJson('/jobs', input),
  updateJobRules: (id, rules) => run('PATCH', `/jobs/${id}`, { rules }),
  getJob: (id) => getJson(`/jobs/${id}`),
  getCleanRows: (id, params) => getJson(`/jobs/${id}/rows?${query(params)}`),
  getAnalysis: (id, filter) => getJson(`/jobs/${id}/analysis?${query(filter)}`),
  exportJob: async (id, params) => (await send('GET', `/jobs/${id}/export?${query(params)}`)).blob(),
  recordExports: (id, formats) => run('POST', `/jobs/${id}/exports`, { formats }),
  listMyJobs: () => getJson('/me/jobs'),
  deleteJob: (id) => run('DELETE', `/jobs/${id}`),

  createTicket: (form) => postJson('/tickets', form),
  listTickets: () => getJson('/tickets'),
  markTicketSeen: (id) => run('POST', `/tickets/${id}/seen`),

  adminStats: () => getJson('/admin/stats'),
  adminListUsers: () => getJson('/admin/users'),
  adminUpdateUser: (id, change) => patchJson(`/admin/users/${id}`, change),
  adminListJobs: () => getJson('/admin/files'),
  adminListTickets: () => getJson('/admin/tickets'),
  adminUpdateTicket: (id, change) => patchJson(`/admin/tickets/${id}`, change),
  adminAuditLog: () => getJson('/admin/audit-logs'),
};
