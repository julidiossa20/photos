import { useEffect, useState } from 'react';

const key = 'photos-theme';

export function useAppearance() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem(key) ?? 'system',
  );
  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (preference.matches ? 'dark' : 'light') : theme;
    };
    const sync = (event: StorageEvent) => {
      if (event.key === key) setTheme(event.newValue ?? 'system');
    };
    apply();
    localStorage.setItem(key, theme);
    preference.addEventListener('change', apply);
    window.addEventListener('storage', sync);
    return () => {
      preference.removeEventListener('change', apply);
      window.removeEventListener('storage', sync);
    };
  }, [theme]);
  return [theme, setTheme] as const;
}
