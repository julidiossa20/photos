import { type ReactNode, useState } from 'react';
import { Button } from '../../core/Button';
import { Icon } from '../../core/Icon';
import { Panel } from '../../core/Panel';
import styles from './HelpPage.module.css';

export function HelpTutorial({
  steps,
  result,
}: {
  steps: ReactNode[];
  result: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const done = step === steps.length;
  return (
    <Panel className={styles.tutorial}>
      <strong>Ejemplo guiado</strong>
      <p>Practica con datos de ejemplo. Tu biblioteca no cambia.</p>
      <progress
        aria-label="Progreso del ejemplo"
        value={Math.min(step + 1, steps.length)}
        max={steps.length}
      />
      <div className={styles.tutorialStep} aria-live="polite">
        <strong>
          {done ? 'Resultado esperado' : `Paso ${step + 1} de ${steps.length}`}
        </strong>
        {done ? result : steps[step]}
      </div>
      <div className={styles.tutorialActions}>
        <Button
          variant="secondary"
          onClick={() => setStep(step - 1)}
          disabled={step === 0}
        >
          <Icon name="previous" /> Atrás
        </Button>
        <Button onClick={() => setStep(done ? 0 : step + 1)}>
          {done
            ? 'Repetir ejemplo'
            : step === steps.length - 1
              ? 'Ver resultado'
              : 'Siguiente'}
          {!done && <Icon name="next" />}
        </Button>
      </div>
    </Panel>
  );
}
