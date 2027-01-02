import { isNative } from '@photos/native';
import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import type { SetURLSearchParams } from 'react-router-dom';
import { cents, countryNames, type Snapshot } from '../../../client';
import { Amount } from '../../../FinancialPrivacy';
import { recordName } from '../../../RecordForm';
import { FlowComparison } from './FlowComparison';

export function TransactionsOverview({
  snapshot,
  params,
  setParams,
  query,
  moneyType,
  setMoneyType,
  category,
  setCategory,
  hidden,
  openExport,
  ledgerUrl,
}: {
  snapshot: Snapshot;
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  query: string;
  moneyType: string;
  setMoneyType: (type: string) => void;
  category: string;
  setCategory: (id: string) => void;
  hidden: boolean;
  openExport: () => void;
  ledgerUrl: string;
}) {
  return (
    <>
      <FlowComparison snapshot={snapshot} />
      <div className="home-actions">
        <form
          className="home-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const q = String(new FormData(event.currentTarget).get('q') ?? '');
            setParams({ ...Object.fromEntries(params), q });
          }}
        >
          <SearchField
            label="Buscar movimientos"
            name="q"
            defaultValue={query}
          />
          <Button variant="secondary">Buscar</Button>
        </form>
        <SelectField
          label="Tipo"
          value={moneyType}
          onChange={(event) => setMoneyType(event.currentTarget.value)}
        >
          <option value="">Todos</option>
          <option value="expense">Gastos</option>
          <option value="income">Ingresos</option>
        </SelectField>
        <SelectField
          label="Categoría"
          value={category}
          onChange={(event) => setCategory(event.currentTarget.value)}
        >
          <option value="">Todas</option>
          {snapshot.data.categories.map((row) => (
            <option key={row.id} value={row.id}>
              {recordName(row)}
            </option>
          ))}
        </SelectField>
        {hidden || isNative() ? (
          <Button variant="subtle" onClick={openExport}>
            <Icon name="download" />
            Exportar mes en CSV
          </Button>
        ) : (
          <a className="home-export-link" href={ledgerUrl}>
            <Icon name="download" />
            Exportar mes en CSV
          </a>
        )}
      </div>
      <div className="home-panels">
        <Panel>
          <h2>Evolución mensual</h2>
          <table className="home-table">
            <thead>
              <tr>
                <th>Mes</th>
                <th>Moneda</th>
                <th>Ingresos</th>
                <th>Gastos</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.summary.map((month) => (
                <tr key={`${month.month}-${month.currency}`}>
                  <th>{month.month}</th>
                  <td>{month.currency}</td>
                  <td>
                    <Amount
                      value={cents(month.income)}
                      currency={month.currency}
                    />
                  </td>
                  <td>
                    <Amount
                      value={cents(month.expenses)}
                      currency={month.currency}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel>
          <h2>Gastos por categoría</h2>
          {snapshot.byCategory.length ? (
            <ul className="home-list">
              {(hidden
                ? [...snapshot.byCategory].sort(
                    (a, b) =>
                      a.name.localeCompare(b.name) ||
                      a.country.localeCompare(b.country) ||
                      a.currency.localeCompare(b.currency),
                  )
                : snapshot.byCategory
              ).map((row) => (
                <li key={`${row.category_id}-${row.country}-${row.currency}`}>
                  {row.name} ·{' '}
                  {countryNames[row.country as keyof typeof countryNames] ??
                    row.country}{' '}
                  · <Amount value={cents(row.amount)} currency={row.currency} />
                </li>
              ))}
            </ul>
          ) : (
            <p>No hay gastos para este periodo.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
