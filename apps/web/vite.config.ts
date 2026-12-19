import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { helpContent } from './helpContent.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
export default defineConfig(({ mode }) => {
  const values = loadEnv(mode, root, ['VITE_', 'PORT', 'DEV_API_TARGET']);
  if (mode === 'android') {
    const origin = values.VITE_ANDROID_API_ORIGIN;
    if (
      !origin ||
      new URL(origin).protocol !== 'https:' ||
      new URL(origin).origin !== origin
    ) {
      throw new Error(
        'Configura VITE_ANDROID_API_ORIGIN como origen HTTPS sin ruta',
      );
    }
  }
  return {
    plugins: [react(), helpContent()],
    envDir: root,
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/auth': { target: 'http://127.0.0.1:5175', ws: true },
        '/home': { target: 'http://127.0.0.1:5176', ws: true },
        '/documents': {
          target: 'http://127.0.0.1:5174',
          ws: true,
        },
        '/api': {
          target:
            values.DEV_API_TARGET ||
            `http://127.0.0.1:${values.PORT || '3000'}`,
        },
      },
    },
  };
});
