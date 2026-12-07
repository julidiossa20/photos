import styles from './Avatar.module.css';

export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase();
  return (
    <span className={styles.avatar} aria-hidden="true">
      {initials}
    </span>
  );
}
