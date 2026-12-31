import { httpApi } from './http';
import { mockAuth } from './mock-auth';
import { mockFiles } from './mock-files';
import type { Api } from './types';

/** Set VITE_USE_MOCK=true in the root .env to try login and data import without a backend. */
export const usingMock = import.meta.env.VITE_USE_MOCK === 'true';

export const api: Api = usingMock ? { ...httpApi, ...mockAuth, ...mockFiles } : httpApi;
