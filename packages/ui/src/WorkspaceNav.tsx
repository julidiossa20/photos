import type { ReactNode } from 'react';
import styles from './WorkspaceNav.module.css';

export function WorkspaceRail({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <nav className={styles.rail} aria-label={label}>
      {children}
    </nav>
  );
}

export function NavigationGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.group}>
      <p className={styles.label}>{label}</p>
      <div className={styles.items}>{children}</div>
    </div>
  );
}
