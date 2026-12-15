import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// API routes the dev server forwards to the Nest app on :3000.
const api = ['/auth', '/patients', '/claims', '/payments', '/reports', '/eligibility-checks', '/audit-log', '/health'];

export default defineConfig({
  plugins: [react()],
  // Built into ../public, which the Nest app serves at /.
  build: { outDir: '../public', emptyOutDir: true },
  server: { proxy: Object.fromEntries(api.map((p) => [p, 'http://localhost:3000'])) },
});
