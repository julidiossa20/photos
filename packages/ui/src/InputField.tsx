import { type ComponentProps, useId } from 'react';
import { FieldLabel } from './FieldHelp';
import styles from './InputField.module.css';

type InputFieldProps = ComponentProps<'input'> & {
  label: string;
  name: string;
  hint?: string;
  help?: string;
};

export function InputField({
  label,
  hint,
  help,
  'aria-describedby': describedBy,
  ...inputProps
}: InputFieldProps) {
  const hintId = useId();
  const controlId = inputProps.id ?? `${hintId}-input`;
  const description = [describedBy, hint ? hintId : undefined]
    .filter(Boolean)
    .join(' ');

  const input = (
    <input
      {...inputProps}
      id={controlId}
      className={[styles.input, inputProps.className].filter(Boolean).join(' ')}
      aria-describedby={description || undefined}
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
    </>
  );
}
