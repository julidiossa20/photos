import type { ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import styles from './Button.module.css';

type Variant = 'secondary' | 'subtle' | 'compact' | 'danger';
type ButtonStyle = { variant?: Variant };

function buttonClass(variant?: Variant) {
  return variant ? `${styles.button} ${styles[variant]}` : styles.button;
}

export function Button({
  variant,
  ...props
}: Omit<ComponentProps<'button'>, 'className'> & ButtonStyle) {
  return <button {...props} className={buttonClass(variant)} />;
}

export function ButtonLink({
  variant,
  ...props
}: Omit<ComponentProps<typeof Link>, 'className'> & ButtonStyle) {
  return <Link {...props} className={buttonClass(variant)} />;
}
