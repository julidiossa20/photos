import { Capacitor } from '@capacitor/core';

/** WebView address for a file Android owns (file:// or content://), for previews only. */
export function localFileSource(uri: string) {
  return Capacitor.convertFileSrc(uri);
}
