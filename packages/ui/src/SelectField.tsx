import { type ComponentProps, useId } from 'react';
import { FieldLabel } from './FieldHelp';
import styles from './SelectField.module.css';

export function SelectField({
  label,
  id,
  help,
  children,
  ...props
}: ComponentProps<'select'> & { label: string; help?: string }) {
  const generated = useId();
  const select = (
    <select id={id ?? generated} {...props}>
      {children}
    </select>
  );
  return help ? (
    <div className={styles.field}>
      <FieldLabel id={id ?? generated} label={label} help={help} />
      {select}
    </div>
  ) : (
    <label className={styles.field} htmlFor={id ?? generated}>
      <span>{label}</span>
      {select}
    </label>
  );
}
