import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { helpContent } from './helpContent.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
export default defineConfig(({ mode }) => {
  const values = loadEnv(mode, root, ['VITE_', 'PORT']);
  if (mode === 'android') {
    // Optional: only pre-fills the server screen; the app stores the real one.
    const origin = values.VITE_ANDROID_API_ORIGIN;
    if (
      origin &&
      (!URL.canParse(origin) ||
        new URL(origin).protocol !== 'https:' ||
        new URL(origin).origin !== origin)
    ) {
      throw new Error(
        'VITE_ANDROID_API_ORIGIN debe ser un origen HTTPS sin ruta',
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
        '/api': {
          target: `http://127.0.0.1:${values.PORT || '3000'}`,
        },
      },
    },
  };
});
