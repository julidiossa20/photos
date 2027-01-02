import styles from './Skeleton.module.css';

/** Neutral loading placeholder; announces a single status message to assistive tech. */
export function Skeleton({
  lines = 3,
  label = 'Cargando…',
}: {
  lines?: number;
  label?: string;
}) {
  return (
    <div className={styles.skeleton} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} aria-hidden="true" />
      ))}
    </div>
  );
}
