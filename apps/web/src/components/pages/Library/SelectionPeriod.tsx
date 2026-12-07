import { captureDaySchema, captureMonthSchema } from '@photos/shared';
import { type FormEvent, useState } from 'react';
import { Button } from '../../core/Button';
import styles from './LibraryPage.module.css';

export function SelectionPeriod({
  disabled,
  onApply,
}: {
  disabled: boolean;
  onApply(from: string, to: string): void;
}) {
  const [precision, setPrecision] = useState<'day' | 'month'>('day');
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const date = (
      precision === 'day' ? captureDaySchema : captureMonthSchema
    ).safeParse(new FormData(event.currentTarget).get('date'));
    if (!date.success) return;
    if (precision === 'day') {
      onApply(date.data, date.data);
      return;
    }
    const from = `${date.data}-01`;
    const end = new Date(`${from}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    onApply(from, `${date.data}-${end.getUTCDate()}`);
  }
  return (
    <details className={styles.selectionPeriod}>
      <summary>Elegir un día o mes</summary>
      <form onSubmit={apply}>
        <label>
          Periodo de la selección{' '}
          <select
            value={precision}
            disabled={disabled}
            onChange={(event) => {
              setPrecision(event.target.value === 'month' ? 'month' : 'day');
            }}
          >
            <option value="day">Día</option>
            <option value="month">Mes</option>
          </select>
        </label>
        <label>
          {precision === 'day' ? 'Fecha' : 'Mes y año'}{' '}
          <input
            key={precision}
            name="date"
            required
            type={precision === 'day' ? 'date' : 'month'}
            disabled={disabled}
          />
        </label>
        <Button type="submit" variant="secondary" disabled={disabled}>
          Ver archivos del periodo
        </Button>
      </form>
    </details>
  );
}
