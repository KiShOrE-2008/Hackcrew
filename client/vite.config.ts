import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// The site's full address for link previews (index.html): APP_URL if set, the project's address on Vercel, or
// the live site. Previews need an absolute https address for the picture, so a relative path will not do
process.env.VITE_SITE_URL ||= (
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://hack-crew.vercel.app')
).replace(/\/$/, '');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // The Express API runs separately in development; same-origin requests keep the session cookie simple
    proxy: { '/api': `http://localhost:${process.env.API_PORT || 4000}` },
  },
});
