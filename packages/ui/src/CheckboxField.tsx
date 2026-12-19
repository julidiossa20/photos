import type { ComponentProps } from 'react';
import styles from './CheckboxField.module.css';

export function CheckboxField({
  label,
  ...inputProps
}: Omit<ComponentProps<'input'>, 'type' | 'className'> & { label: string }) {
  return (
    <label className={styles.field}>
      <input {...inputProps} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}
