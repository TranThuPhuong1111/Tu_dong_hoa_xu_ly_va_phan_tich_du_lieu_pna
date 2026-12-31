import { ApiError, type Api, type User } from './types';

async function request<T>(method: string, path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Vui lòng thử lại.');
  }
  if (!res.ok) {
    // Below 500 the API explains itself in Vietnamese. Above that the text is not meant for users.
    const message = res.status < 500 && (await res.json().catch(() => null))?.message;
    throw new ApiError(res.status, message || 'Máy chủ gặp lỗi. Vui lòng thử lại.');
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const notReady = async (): Promise<never> => {
  throw new ApiError(501, 'Chức năng này đang được xây dựng.');
};

export const httpAuth: Omit<Api, 'uploadFile' | 'deleteFile'> = {
  async me() {
    try {
      return await request<User>('GET', '/auth/me');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  login: (input) => request('POST', '/auth/login', input),
  register: (input) => request('POST', '/auth/register', input),
  logout: () => request('POST', '/auth/logout'),
  loginWithGoogle: notReady, // Task 1.6
  forgotPassword: notReady, // Task 1.7
  resetPassword: notReady, // Task 1.7
};
