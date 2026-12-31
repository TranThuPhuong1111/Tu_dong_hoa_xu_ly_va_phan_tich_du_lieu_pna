import { ApiError, type Api, type User } from './types';

// MOCK ONLY: accounts and passwords sit in localStorage, exactly like the approved HTML demo.
const DB_KEY = 'mock_accounts';
const SESSION_KEY = 'mock_session';
const RESET_LIFETIME_MS = 15 * 60 * 1000;

interface Account extends User {
  password: string | null;
  status: 'active' | 'locked';
}
interface Db {
  accounts: Account[];
  resets: { token: string; accountId: string; expiresAt: number }[];
}

const seed = (): Db => ({
  accounts: (
    [
      ['u1', 'Nguyễn Thị Lan', 'lan@demo.vn', 'user', 'active'],
      ['u2', 'Trần Minh Đức', 'duc@demo.vn', 'user', 'active'],
      ['u3', 'Lê Hoàng Nam', 'nam@demo.vn', 'user', 'active'],
      ['u4', 'Phạm Thu Hà', 'ha@demo.vn', 'user', 'locked'],
      ['u5', 'Vũ Quốc Bảo', 'bao@demo.vn', 'user', 'active'],
      ['u6', 'Đỗ Mai Anh', 'maianh@demo.vn', 'user', 'active'],
      ['u7', 'Hoàng Gia Huy', 'huy@demo.vn', 'user', 'active'],
      ['a1', 'Ngô Quang Minh', 'admin@demo.vn', 'admin', 'active'],
    ] as const
  ).map(([id, name, email, role, status]) => ({ id, name, email, role, status, password: 'demo123' })),
  resets: [],
});

const load = (): Db => JSON.parse(localStorage.getItem(DB_KEY) ?? 'null') ?? seed();
const save = (db: Db): void => localStorage.setItem(DB_KEY, JSON.stringify(db));
const publicUser = ({ id, email, name, role }: Account): User => ({ id, email, name, role });

const clearSession = (): void => {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
};

function startSession(account: Account, remember: boolean): User {
  if (account.status === 'locked') {
    throw new ApiError(403, 'Tài khoản đã bị khóa. Liên hệ quản trị viên.');
  }
  clearSession();
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, account.id);
  return publicUser(account);
}

export function resetMockAccounts(): void {
  localStorage.removeItem(DB_KEY);
}

export const mockAuth: Pick<
  Api,
  'me' | 'login' | 'loginWithGoogle' | 'register' | 'logout' | 'forgotPassword' | 'resetPassword'
> = {
  async me() {
    const id = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    const account = load().accounts.find((a) => a.id === id && a.status === 'active');
    return account ? publicUser(account) : null;
  },

  async login({ identifier, password, remember }) {
    const key = identifier.trim().toLowerCase();
    const account = load().accounts.find((a) => a.email === key || a.email.split('@')[0] === key);
    if (!account || account.password !== password) {
      throw new ApiError(401, 'Email hoặc mật khẩu không đúng.');
    }
    return startSession(account, remember);
  },

  async loginWithGoogle() {
    return startSession(load().accounts.find((a) => a.id === 'u2')!, false);
  },

  async register({ name, email, password }) {
    const db = load();
    const normalized = email.trim().toLowerCase();
    if (db.accounts.some((a) => a.email === normalized)) {
      throw new ApiError(409, 'Email đã được đăng ký.');
    }
    const account: Account = {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: normalized,
      role: 'user',
      status: 'active',
      password,
    };
    db.accounts.push(account);
    save(db);
    return startSession(account, false);
  },

  async logout() {
    clearSession();
  },

  async forgotPassword({ email }) {
    const db = load();
    const account = db.accounts.find((a) => a.email === email.trim().toLowerCase());
    if (!account) return; // Same answer either way, so nobody can probe which emails exist.
    const token = crypto.randomUUID();
    db.resets.push({ token, accountId: account.id, expiresAt: Date.now() + RESET_LIFETIME_MS });
    save(db);
    console.info(`[mock] Link đặt lại mật khẩu: ${location.origin}/?reset=${token}`);
  },

  async resetPassword({ token, password }) {
    const db = load();
    const reset = db.resets.find((r) => r.token === token);
    if (!reset || reset.expiresAt < Date.now()) {
      throw new ApiError(400, 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
    }
    db.accounts.find((a) => a.id === reset.accountId)!.password = password;
    db.resets = db.resets.filter((r) => r.accountId !== reset.accountId);
    save(db);
  },
};
