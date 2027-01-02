import type { ComponentProps } from 'react';
import styles from './Switch.module.css';

/** On/off setting that applies immediately or with the form. */
export function Switch({
  label,
  description,
  ...input
}: Omit<
  ComponentProps<'input'>,
  'type' | 'role' | 'className' | 'checked' | 'defaultChecked'
> & {
  label: string;
  description?: string;
  checked: boolean;
}) {
  return (
    <label className={styles.switch}>
      <span className={styles.text}>
        <span>{label}</span>
        {description && (
          <small className={styles.description}>{description}</small>
        )}
      </span>
      <input
        {...input}
        type="checkbox"
        role="switch"
        aria-checked={input.checked}
      />
    </label>
  );
}
