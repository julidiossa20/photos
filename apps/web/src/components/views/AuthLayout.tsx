import type { PropsWithChildren } from 'react';
import { Outlet } from 'react-router-dom';
import { Brand } from './Brand';
import styles from './LibraryLayout.module.css';

export function AuthLayout({ children }: PropsWithChildren) {
  return (
    <main className={styles.auth}>
      <Brand />
      {children ?? <Outlet />}
    </main>
  );
}
