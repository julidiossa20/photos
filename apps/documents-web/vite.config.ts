import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  const values = loadEnv(mode, root, ['VITE_', 'PORT', 'DEV_API_TARGET']);
  return {
    base: '/documents/',
    envDir: root,
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5174,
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
