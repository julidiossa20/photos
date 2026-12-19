import { type ComponentProps, useId } from 'react';
import styles from './InputField.module.css';

type InputFieldProps = ComponentProps<'input'> & {
  label: string;
  name: string;
  hint?: string;
};

export function InputField({
  label,
  hint,
  'aria-describedby': describedBy,
  ...inputProps
}: InputFieldProps) {
  const hintId = useId();
  const description = [describedBy, hint ? hintId : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <label className={styles.label}>
        {label}
        <input
          {...inputProps}
          className={[styles.input, inputProps.className]
            .filter(Boolean)
            .join(' ')}
          aria-describedby={description || undefined}
        />
      </label>
      {hint && (
        <small className={styles.hint} id={hintId}>
          {hint}
        </small>
      )}
    </>
  );
}
