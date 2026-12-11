import { Link } from 'react-router-dom';
import styles from './LibraryLayout.module.css';

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link className={styles.brand} to={to} aria-label="Photos">
      <img src="/photos.svg" width="30" height="30" alt="" />
      <span>Photos</span>
    </Link>
  );
}
