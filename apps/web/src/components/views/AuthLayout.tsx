import { Outlet } from 'react-router-dom';
import { Brand } from './Brand';
import styles from './LibraryLayout.module.css';

export function AuthLayout() {
  return (
    <main className={styles.auth}>
      <Brand />
      <Outlet />
    </main>
  );
}
