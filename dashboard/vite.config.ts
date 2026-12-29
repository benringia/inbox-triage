import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig, type Plugin } from 'vite';

// Only in the build: the dev server needs inline scripts for hot reload.
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works under any folder of a static host.
  base: './',
  plugins: [vue(), tailwindcss(), csp],
  // The draft check is shared with the server, one folder up.
  server: {
    fs: { allow: ['..'] },
    // Live mode: the server (npm run serve) answers /api, so the browser sees one origin and needs no CORS.
    proxy: mode === 'live' ? { '/api': process.env.API_URL || 'http://127.0.0.1:8787' } : undefined,
  },
}));
