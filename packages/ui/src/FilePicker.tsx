import { type ComponentProps, useId, useState } from 'react';
import { Icon } from './Icon';
import styles from './FilePicker.module.css';

/** File input presented as a drop area; it shows the chosen file names. */
export function FilePicker({
  label,
  hint,
  onChange,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'className'> & {
  label: string;
  hint?: string;
}) {
  const id = useId();
  const [names, setNames] = useState<string[]>([]);
  return (
    <label className={styles.picker}>
      <input
        {...input}
        type="file"
        className={styles.input}
        aria-describedby={hint ? id : undefined}
        onChange={(event) => {
          setNames([...(event.target.files ?? [])].map((file) => file.name));
          onChange?.(event);
        }}
      />
      <span className={styles.icon}>
        <Icon name="upload" />
      </span>
      <span className={styles.text}>
        <strong>{label}</strong>
        <small id={id}>
          {names.length
            ? names.length === 1
              ? names[0]
              : `${names.length} archivos seleccionados`
            : hint}
        </small>
      </span>
    </label>
  );
}
