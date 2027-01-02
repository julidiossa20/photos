import { homeCurrencies } from '@photos/shared';
import { SelectField } from '@photos/ui/SelectField';
import type { SetURLSearchParams } from 'react-router-dom';

export function ContextFilters({
  current,
  period,
  params,
  setParams,
  country,
  selectedCurrency,
}: {
  current: string;
  period: string;
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  country?: string;
  selectedCurrency?: string;
}) {
  return (
    <div className="home-actions home-context-filters">
      {[
        'start',
        'accounts',
        'debts',
        'money',
        'bills',
        'budgets',
        'goals',
        'calendar',
      ].includes(current) && (
        <div className="home-actions">
          <SelectField
            label="País"
            value={country ?? ''}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              if (event.currentTarget.value)
                next.set('country', event.currentTarget.value);
              else next.delete('country');
              setParams(next);
            }}
          >
            <option value="">Todas</option>
            <option value="ES">España</option>
            <option value="CO">Colombia</option>
            <option value="OTHER">Otros países</option>
          </SelectField>
          <SelectField
            label="Moneda"
            value={selectedCurrency ?? ''}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              if (event.currentTarget.value)
                next.set('currency', event.currentTarget.value);
              else next.delete('currency');
              setParams(next);
            }}
          >
            <option value="">Todas</option>
            {homeCurrencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </SelectField>
        </div>
      )}
      {!['accounts', 'debts', 'goals', 'meals'].includes(current) && (
        <label>
          Periodo
          <input
            key={period}
            type="month"
            defaultValue={period.slice(0, 7)}
            onBlur={(event) => {
              const month = event.currentTarget.value;
              if (!month) event.currentTarget.value = period.slice(0, 7);
              else if (month !== period.slice(0, 7))
                setParams({ ...Object.fromEntries(params), month });
            }}
          />
        </label>
      )}
    </div>
  );
}
