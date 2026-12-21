import { type ComponentProps, useId } from 'react';
import { FieldLabel } from './FieldHelp';
import styles from './InputField.module.css';

type InputFieldProps = ComponentProps<'input'> & {
  label: string;
  name: string;
  hint?: string;
  help?: string;
  error?: string;
};

export function InputField({
  label,
  hint,
  help,
  error,
  'aria-describedby': describedBy,
  ...inputProps
}: InputFieldProps) {
  const hintId = useId();
  const controlId = inputProps.id ?? `${hintId}-input`;
  const errorId = `${hintId}-error`;
  const description = [
    describedBy,
    hint ? hintId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  const input = (
    <input
      {...inputProps}
      id={controlId}
      className={[styles.input, inputProps.className].filter(Boolean).join(' ')}
      aria-describedby={description || undefined}
      aria-invalid={error ? true : inputProps['aria-invalid']}
    />
  );
  return (
    <>
      {help ? (
        <div className={styles.label}>
          <FieldLabel id={controlId} label={label} help={help} />
          {input}
        </div>
      ) : (
        <label className={styles.label} htmlFor={controlId}>
          {label}
          {input}
        </label>
      )}
      {hint && (
        <small className={styles.hint} id={hintId}>
          {hint}
        </small>
      )}
      {error && (
        <small className={styles.error} id={errorId}>
          {error}
        </small>
      )}
    </>
  );
}
