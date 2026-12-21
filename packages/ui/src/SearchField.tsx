import { type ComponentProps, useId } from 'react';
import styles from './InputField.module.css';

type SearchFieldProps = Omit<ComponentProps<'input'>, 'type'> & {
  label: string;
  name: string;
  hint?: string;
};

export function SearchField({
  label,
  hint,
  'aria-describedby': describedBy,
  ...inputProps
}: SearchFieldProps) {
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
          type="search"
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
