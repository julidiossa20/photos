import { type ReactNode, useEffect, useId, useRef } from 'react';
import styles from './FormField.module.css';

export type FormControlProps = {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
};

/** Label, hint and error around any control; the render prop wires ids. */
export function FormField({
  label,
  hint,
  hintTone = 'neutral',
  error,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  /** "valid" shows the hint as a confirmation of the accepted range. */
  hintTone?: 'neutral' | 'valid';
  error?: string;
  wide?: boolean;
  children(control: FormControlProps): ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={wide ? `${styles.field} ${styles.wide}` : styles.field}
      data-invalid={error ? true : undefined}
    >
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children({
        id,
        'aria-describedby': describedBy || undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {hint && (
        <small className={styles.hint} id={hintId} data-tone={hintTone}>
          {hint}
        </small>
      )}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

/** One column on narrow containers and two when the form has room. */
export function FormGrid({ children }: { children: ReactNode }) {
  return (
    <div className={styles.container}>
      <div className={styles.grid}>{children}</div>
    </div>
  );
}

/** Red message under a control; pair its id with the control's aria-describedby. */
export function FieldError({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <small className={styles.error} id={id}>
      {children}
    </small>
  );
}

export type FieldIssue = {
  /** Name or id of the control that must be corrected. */
  field: string;
  label: string;
  message: string;
};

/**
 * Summary shown above the actions: "Corrige el campo X antes de guardar".
 * It receives focus when it appears so screen readers announce it.
 */
export function FormErrorSummary<Issue extends FieldIssue>({
  issues,
  onSelect,
  focus = true,
}: {
  issues: readonly Issue[];
  onSelect?(issue: Issue): void;
  /** Set to false when the form moves focus to the first invalid field. */
  focus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const count = issues.length;
  useEffect(() => {
    if (count && focus) ref.current?.focus();
  }, [count, focus]);
  if (!count) return null;
  const heading =
    count === 1
      ? `Corrige el campo «${issues[0]?.label}» antes de guardar.`
      : `Corrige ${count} campos antes de guardar.`;
  return (
    <div className={styles.summary} role="alert" tabIndex={-1} ref={ref}>
      <strong>{heading}</strong>
      <ul>
        {issues.map((issue) => (
          <li key={`${issue.field}-${issue.message}`}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(issue)}>
                {issue.label}
              </button>
            ) : (
              <span>{issue.label}</span>
            )}
            : {issue.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
