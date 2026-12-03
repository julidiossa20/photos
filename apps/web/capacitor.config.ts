import type { CapacitorConfig } from '@capacitor/cli';

export default {
  appId: process.env.ANDROID_APP_ID || 'dev.photos.starter',
  appName: 'Photos',
  webDir: 'dist',
  server: { hostname: 'localhost', androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false },
} satisfies CapacitorConfig;
