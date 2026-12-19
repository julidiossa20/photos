import { type ComponentProps, useId } from 'react';
import styles from './SelectField.module.css';

export function SelectField({
  label,
  id,
  children,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  const generated = useId();
  return (
    <label className={styles.field} htmlFor={id ?? generated}>
      <span>{label}</span>
      <select id={id ?? generated} {...props}>
        {children}
      </select>
    </label>
  );
}
