import styles from './ProgressBar.module.css';

export function ProgressBar({
  value,
  max = 100,
  label = 'Progreso',
  tone = 'default',
}: {
  value: number;
  max?: number;
  label?: string;
  tone?: 'default' | 'warning' | 'danger';
}) {
  const bounded = Math.max(0, Math.min(max, value));
  const percent = max > 0 ? Math.round((bounded / max) * 100) : 0;
  return (
    <div className={styles.progress} data-tone={tone}>
      <progress aria-label={label} max={max} value={bounded} />
      <span>{percent} %</span>
    </div>
  );
}
