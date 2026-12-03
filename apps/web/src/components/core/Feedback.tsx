import type { ReactNode } from 'react';
import styles from './Feedback.module.css';

export function Feedback({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div role={error ? 'alert' : 'status'} className={styles.feedback}>
      {children}
    </div>
  );
}
