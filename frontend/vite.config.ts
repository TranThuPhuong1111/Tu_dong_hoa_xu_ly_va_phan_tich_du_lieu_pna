import { defineConfig } from 'vite';

export default defineConfig({
  // One .env for the whole repo. Only names starting with VITE_ reach the browser.
  envDir: '..',
  server: {
    // Same origin as the API in dev too, so session cookies behave like production.
    // Keeping the Host header lets the API see that a request comes from its own pages.
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
});
