import { defineConfig } from 'vitest/config';
import { helpContent } from './apps/web/helpContent.ts';

export default defineConfig({
  plugins: [helpContent()],
  test: { setupFiles: ['./apps/web/test/setup.ts'] },
});
