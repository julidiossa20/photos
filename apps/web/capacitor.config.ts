import type { CapacitorConfig } from '@capacitor/cli';

export default {
  appId: process.env.ANDROID_APP_ID || 'dev.julidiossa.photos',
  appName: process.env.ANDROID_APP_NAME || 'Photos',
  // Built by scripts/android-web.mjs: Photos at / plus /auth, /documents, /home.
  webDir: 'dist-android',
  server: { hostname: 'localhost', androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false },
} satisfies CapacitorConfig;
