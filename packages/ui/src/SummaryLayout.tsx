import type { ReactNode } from 'react';
import styles from './SummaryLayout.module.css';

/** Main content with a summary panel beside it on desktop and below it on phones. */
export function SummaryLayout({
  children,
  summary,
  summaryLabel = 'Resumen',
}: {
  children: ReactNode;
  summary: ReactNode;
  summaryLabel?: string;
}) {
  return (
    <div className={styles.layout}>
      <div className={styles.main}>{children}</div>
      <aside className={styles.summary} aria-label={summaryLabel}>
        {summary}
      </aside>
    </div>
  );
}
