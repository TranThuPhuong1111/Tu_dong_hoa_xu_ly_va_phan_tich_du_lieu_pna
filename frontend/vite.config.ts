import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Same origin as the API in dev too, so session cookies behave like production.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
