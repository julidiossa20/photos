import type { ReactNode } from 'react';
import styles from './ActionBar.module.css';

/** Bottom row of form actions; it stays visible on phones while scrolling. */
export function ActionBar({
  children,
  start,
}: {
  children: ReactNode;
  start?: ReactNode;
}) {
  return (
    <div className={styles.bar}>
      {start && <div className={styles.start}>{start}</div>}
      <div className={styles.end}>{children}</div>
    </div>
  );
}
