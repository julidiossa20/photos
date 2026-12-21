import type { ReactNode } from 'react';
import styles from './Feedback.module.css';

export function Feedback({
  children,
  error = false,
  id,
}: {
  children: ReactNode;
  error?: boolean;
  id?: string;
}) {
  return (
    <div id={id} role={error ? 'alert' : 'status'} className={styles.feedback}>
      {children}
    </div>
  );
}
