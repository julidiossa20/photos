import { InputField } from '@photos/ui/InputField';
import { SelectField } from '@photos/ui/SelectField';
import {
  daysBetween,
  type MealView,
  mealViews,
  type Period,
  periodRange,
  rangeLabel,
} from '../../../utils/periods';

export type PeriodChoice = MealView | 'custom';
export const maxPeriodDays = 31;

/** Selected range, or a message naming the field to correct. */
export function resolvePeriod(
  choice: PeriodChoice,
  anchor: string,
  custom: Period,
):
  | { period: Period; error?: undefined }
  | { period?: undefined; error: string } {
  if (choice !== 'custom') return { period: periodRange(choice, anchor) };
  if (!custom.start || !custom.end)
    return { error: 'Indica las fechas «Desde» y «Hasta».' };
  if (custom.end < custom.start)
    return { error: '«Hasta» debe ser igual o posterior a «Desde».' };
  if (daysBetween(custom) + 1 > maxPeriodDays)
    return { error: `El intervalo puede tener hasta ${maxPeriodDays} días.` };
  return { period: custom };
}

/** Period selector shared by the copy and shopping dialogs. */
export function PeriodFields({
  label,
  anchor,
  choice,
  custom,
  setChoice,
  setCustom,
  error,
}: {
  label: string;
  anchor: string;
  choice: PeriodChoice;
  custom: Period;
  setChoice(value: PeriodChoice): void;
  setCustom(value: Period): void;
  error?: string;
}) {
  return (
    <fieldset className="home-form-group">
      <legend>{label}</legend>
      <SelectField
        label="Periodo"
        value={choice}
        onChange={(event) =>
          setChoice(event.currentTarget.value as PeriodChoice)
        }
      >
        {mealViews.map(([key, name]) => (
          <option key={key} value={key}>
            {name}: {rangeLabel(periodRange(key, anchor)).toLowerCase()}
          </option>
        ))}
        <option value="custom">Intervalo personalizado</option>
      </SelectField>
      {choice === 'custom' && (
        <div className="home-period-custom">
          <InputField
            name="start"
            label="Desde"
            type="date"
            required
            value={custom.start}
            onChange={(event) =>
              setCustom({ ...custom, start: event.currentTarget.value })
            }
          />
          <InputField
            name="end"
            label="Hasta"
            type="date"
            required
            value={custom.end}
            min={custom.start}
            hint={`Hasta ${maxPeriodDays} días.`}
            error={error}
            onChange={(event) =>
              setCustom({ ...custom, end: event.currentTarget.value })
            }
          />
        </div>
      )}
    </fieldset>
  );
}
