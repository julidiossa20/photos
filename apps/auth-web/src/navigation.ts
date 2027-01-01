const returnKey = 'photos-auth-return';
const loopWindow = 10_000;

export const browser = {
  replace(url: string) {
    window.location.replace(url);
  },
};

/** Stops a return that bounces back to the portal within a few seconds. */
export function claimReturn(path: string) {
  const stored = sessionStorage.getItem(returnKey) ?? '';
  const separator = stored.indexOf('|');
  const time = Number(stored.slice(0, separator));
  if (
    separator > 0 &&
    stored.slice(separator + 1) === path &&
    Date.now() - time < loopWindow
  ) {
    sessionStorage.removeItem(returnKey);
    return false;
  }
  sessionStorage.setItem(returnKey, `${Date.now()}|${path}`);
  return true;
}
