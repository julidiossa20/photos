import type { ComponentProps, ReactNode } from 'react';
import styles from './ChoiceCard.module.css';
import { Icon, type IconName } from './Icon';

/** Group of radio cards with a visible legend. */
export function ChoiceGroup({
  legend,
  hint,
  children,
}: {
  legend: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {hint && <p className={styles.hint}>{hint}</p>}
      <div className={styles.options}>{children}</div>
    </fieldset>
  );
}

/** Large radio option with icon, title and a short description. */
export function ChoiceCard({
  icon,
  title,
  description,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'className' | 'title'> & {
  icon?: IconName;
  title: string;
  description?: string;
}) {
  return (
    <label className={styles.card}>
      <input {...input} type="radio" className={styles.input} />
      {icon && (
        <span className={styles.icon}>
          <Icon name={icon} />
        </span>
      )}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {description && (
          <span className={styles.description}>{description}</span>
        )}
      </span>
    </label>
  );
}
