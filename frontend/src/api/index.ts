import { httpAuth } from './http-auth';
import { mockAuth } from './mock-auth';
import { mockFiles } from './mock-files';
import type { Api } from './types';

/** Set VITE_USE_MOCK=true in the root .env to run the UI without a backend. */
export const usingMock = import.meta.env.VITE_USE_MOCK === 'true';

// The files API does not exist yet, so files are still read in the browser in both modes.
export const api: Api = { ...(usingMock ? mockAuth : httpAuth), ...mockFiles };
