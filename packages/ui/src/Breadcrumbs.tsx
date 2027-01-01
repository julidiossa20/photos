import { Link } from 'react-router-dom';
import styles from './Breadcrumbs.module.css';

/** Location trail; the last item is the current page. */
export function Breadcrumbs({
  items,
  label = 'Ruta',
}: {
  items: readonly { label: string; to?: string }[];
  label?: string;
}) {
  return (
    <nav aria-label={label} className={styles.breadcrumbs}>
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${index}-${item.label}`}>
              {item.to && !last ? (
                <Link to={item.to}>{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
