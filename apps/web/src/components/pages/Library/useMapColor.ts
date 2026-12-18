import { useSyncExternalStore } from 'react';

function currentColor() {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' ||
    (!theme && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
    ? 'dark'
    : 'light';
}

function watch(change: () => void) {
  const query = window.matchMedia?.('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  query?.addEventListener('change', change);
  return () => {
    observer.disconnect();
    query?.removeEventListener('change', change);
  };
}

export function useMapColor() {
  return useSyncExternalStore(watch, currentColor);
}
