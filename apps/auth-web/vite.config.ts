import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { helpContent } from './helpContent.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  const values = loadEnv(mode, root, ['VITE_', 'PORT', 'DEV_API_TARGET']);
  return {
    base: '/auth/',
    envDir: root,
    plugins: [react(), helpContent()],
    server: {
      host: '127.0.0.1',
      port: 5175,
      strictPort: true,
      proxy: {
        '/api': {
          target:
            values.DEV_API_TARGET ||
            `http://127.0.0.1:${values.PORT || '3000'}`,
        },
      },
    },
  };
});
