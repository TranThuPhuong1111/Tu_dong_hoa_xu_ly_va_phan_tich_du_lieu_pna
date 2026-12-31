import { httpAuth } from './http-auth';
import { mockAuth } from './mock-auth';
import type { Api } from './types';

/** Set VITE_USE_MOCK=true in the root .env to run the UI without a backend. */
export const usingMock = import.meta.env.VITE_USE_MOCK === 'true';

export const api: Api = usingMock ? mockAuth : httpAuth;
