import type { SetURLSearchParams } from 'react-router-dom';

export function BillFilters({
  params,
  billState,
  setParams,
}: {
  params: URLSearchParams;
  billState: string;
  setParams: SetURLSearchParams;
}) {
  return (
    <label>
      Estado{' '}
      <select
        value={billState}
        onChange={(event) =>
          setParams({
            ...Object.fromEntries(params),
            bill: event.currentTarget.value,
          })
        }
      >
        <option value="pending">Por pagar</option>
        <option value="overdue">Vencidas</option>
        <option value="paid">Pagadas</option>
        <option value="all">Todas</option>
      </select>
    </label>
  );
}
