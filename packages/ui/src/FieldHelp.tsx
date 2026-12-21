import { useId, useState } from 'react';
import styles from './FieldHelp.module.css';

export function FieldHelp({
  label,
  text,
  inline = false,
}: {
  label: string;
  text: string;
  inline?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={inline ? `${styles.help} ${styles.inline}` : styles.help}>
      <button
        type="button"
        aria-label={`Ayuda sobre ${label}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((visible) => !visible)}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        onBlur={() => {
          if (inline) setOpen(false);
        }}
      >
        i
      </button>
      <p id={id} hidden={!open}>
        {text}
      </p>
    </div>
  );
}

export function FieldLabel({
  id,
  label,
  help,
}: {
  id: string;
  label: string;
  help: string;
}) {
  return (
    <div className={styles.heading}>
      <label htmlFor={id}>{label}</label>
      <FieldHelp label={label} text={help} inline />
    </div>
  );
}
