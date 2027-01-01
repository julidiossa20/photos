import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

export function EmptyState({
  title,
  description,
  action,
  tone = 'empty',
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  /** Use "error" when the content could not be loaded. */
  tone?: 'empty' | 'error';
}) {
  return (
    <section
      className={
        tone === 'error' ? `${styles.empty} ${styles.error}` : styles.empty
      }
      role={tone === 'error' ? 'alert' : undefined}
    >
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </section>
  );
}
