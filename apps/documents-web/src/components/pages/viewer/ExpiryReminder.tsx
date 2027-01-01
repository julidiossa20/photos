import type { DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { useState } from 'react';
import { api, json, message } from '../../../api';

const choices = [
  [0, 'El mismo día'],
  [30, '30 días antes'],
  [60, '60 días antes'],
  [90, '90 días antes'],
] as const;

function reminderDay(expiresOn: string, daysBefore: number) {
  const date = new Date(`${expiresOn}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - daysBefore);
  return date.toISOString().slice(0, 10);
}

/** Opt-in: the Home calendar only receives a reminder when the person asks for it. */
export function ExpiryReminder({ item }: { item: DocumentItem }) {
  const [daysBefore, setDaysBefore] = useState(30);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string; done?: string }>();
  if (!item.expiresOn || item.state !== 'published' || item.trashed)
    return null;
  const expiresOn = item.expiresOn;
  async function add() {
    if (busy) return;
    setBusy(true);
    setResult(undefined);
    const day = reminderDay(expiresOn, daysBefore);
    try {
      await api.home(
        '/events',
        json('POST', {
          title: `Vence: ${item.name}`.slice(0, 120),
          day,
          notes: 'Recordatorio creado desde Documents.',
        }),
      );
      setResult({
        done: `Recordatorio añadido al calendario de Home para el ${new Date(`${day}T00:00:00`).toLocaleDateString('es')}.`,
      });
    } catch (failure) {
      setResult({ error: message(failure) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="documents-reminder">
      <label>
        Recordármelo en Home{' '}
        <select
          value={daysBefore}
          disabled={busy}
          onChange={(event) => setDaysBefore(Number(event.currentTarget.value))}
        >
          {choices.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Button
        type="button"
        variant="secondary"
        disabled={busy || Boolean(result?.done)}
        onClick={() => void add()}
      >
        Añadir al calendario
      </Button>
      {result?.done && <Feedback>{result.done}</Feedback>}
      {result?.error && <Feedback error>{result.error}</Feedback>}
    </div>
  );
}
