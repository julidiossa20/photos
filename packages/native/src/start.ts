import { claimColdStart, readLastModule, startDestination } from './modules';
import { nativeServerOrigin } from './nativeApi';
import { isNative } from './plugins/core';

/**
 * Runs before a module renders inside the Android app: opens server setup when
 * no server is confirmed and, on a cold start at "/", the last used module.
 * Returns true when it navigated away.
 */
export function nativeStartRedirect() {
  if (!isNative()) return false;
  const target = startDestination({
    pathname: window.location.pathname,
    coldStart: claimColdStart(),
    server: nativeServerOrigin,
    last: readLastModule(nativeServerOrigin),
  });
  if (!target) return false;
  window.location.replace(target);
  return true;
}
