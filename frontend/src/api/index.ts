import { mockAuth } from './mock-auth';
import type { Api } from './types';

// Only the mock exists so far. The real client and the config switch come with tasks 1.8 and 2.12.
export const api: Api = { ...mockAuth };
