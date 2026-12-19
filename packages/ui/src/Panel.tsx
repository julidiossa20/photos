import type { PropsWithChildren } from 'react';
import styles from './Panel.module.css';

export function Panel({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) {
  return (
    <section className={[styles.panel, className].filter(Boolean).join(' ')}>
      {children}
    </section>
  );
}
