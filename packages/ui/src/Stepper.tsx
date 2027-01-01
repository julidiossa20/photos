import type { CSSProperties } from 'react';
import { Icon } from './Icon';
import styles from './Stepper.module.css';

/** Numbered steps with a progress line. Completed steps can be revisited. */
export function Stepper({
  steps,
  current,
  label = 'Pasos',
  onSelect,
}: {
  steps: readonly string[];
  current: number;
  label?: string;
  onSelect?(index: number): void;
}) {
  const progress = steps.length > 1 ? current / (steps.length - 1) : 1;
  return (
    <nav aria-label={label}>
      <ol
        className={styles.stepper}
        style={
          {
            '--count': steps.length,
            '--progress': Math.min(1, Math.max(0, progress)),
          } as CSSProperties
        }
      >
        {steps.map((step, index) => {
          const state =
            index < current ? 'done' : index === current ? 'current' : 'next';
          const content = (
            <>
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? <Icon name="check" /> : index + 1}
              </span>
              <span className={styles.label}>
                <span className="sr-only">
                  {`Paso ${index + 1} de ${steps.length}${state === 'done' ? ', completado' : ''}: `}
                </span>
                {step}
              </span>
            </>
          );
          return (
            <li
              key={step}
              className={styles.step}
              data-state={state}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              {onSelect && state === 'done' ? (
                <button
                  type="button"
                  className={styles.target}
                  onClick={() => onSelect(index)}
                >
                  {content}
                </button>
              ) : (
                <span className={styles.target}>{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
