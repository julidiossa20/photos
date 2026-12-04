import { Link } from 'react-router-dom';
import styles from './LibraryLayout.module.css';

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link className={styles.brand} to={to}>
      <img src="/photos.svg" width="30" height="30" alt="" />
      Photos
    </Link>
  );
}
