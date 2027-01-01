import type { ComponentProps, ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './SelectableTile.module.css';

/** Responsive grid for selectable tiles. */
export function SelectableGrid({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <ul className={styles.grid} aria-label={label}>
      {children}
    </ul>
  );
}

/** Checkbox tile with media content and a green check in the corner. */
export function SelectableTile({
  label,
  caption,
  children,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'className' | 'children'> & {
  label: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <li className={styles.item}>
      <label className={styles.tile}>
        <input
          {...input}
          type="checkbox"
          className={styles.input}
          aria-label={label}
        />
        <span className={styles.media}>{children}</span>
        <span className={styles.check} aria-hidden="true">
          <Icon name="check" />
        </span>
        {caption && <span className={styles.caption}>{caption}</span>}
      </label>
    </li>
  );
}
