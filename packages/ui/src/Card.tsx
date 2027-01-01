import type { ReactNode } from 'react';
import styles from './Card.module.css';

/** Titled surface for a form section or a group of related content. */
export function Card({
  title,
  description,
  actions,
  level = 2,
  className,
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  level?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <section className={[styles.card, className].filter(Boolean).join(' ')}>
      {(title || actions) && (
        <header className={styles.header}>
          <div className={styles.heading}>
            {title && <Heading>{title}</Heading>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
