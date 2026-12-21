import { type ComponentProps, useId } from 'react';
import { FieldLabel } from './FieldHelp';
import fieldStyles from './InputField.module.css';
import styles from './SelectField.module.css';

export function SelectField({
  label,
  id,
  help,
  error,
  children,
  ...props
}: ComponentProps<'select'> & {
  label: string;
  help?: string;
  error?: string;
}) {
  const generated = useId();
  const errorId = `${generated}-error`;
  const select = (
    <select
      id={id ?? generated}
      {...props}
      aria-invalid={error ? true : props['aria-invalid']}
      aria-describedby={
        [props['aria-describedby'], error ? errorId : undefined]
          .filter(Boolean)
          .join(' ') || undefined
      }
    >
      {children}
    </select>
  );
  return (
    <>
      {help ? (
        <div className={styles.field}>
          <FieldLabel id={id ?? generated} label={label} help={help} />
          {select}
        </div>
      ) : (
        <label className={styles.field} htmlFor={id ?? generated}>
          <span>{label}</span>
          {select}
        </label>
      )}
      {error && (
        <small id={errorId} className={fieldStyles.error}>
          {error}
        </small>
      )}
    </>
  );
}
