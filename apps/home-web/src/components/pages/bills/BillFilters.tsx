import { SelectField } from '@photos/ui/SelectField';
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
    <SelectField
      label="Estado"
      value={billState}
      onChange={(event) =>
        setParams({
          ...Object.fromEntries(params),
          bill: event.currentTarget.value,
        })
      }
    >
      <option value="all">Todas las del mes</option>
      <option value="pending">Sin pagar del mes</option>
      <option value="paid">Pagadas del mes</option>
      <option value="scheduled">Pendientes de recibir</option>
      <option value="received">Pendientes de pago</option>
      <option value="overdue">Vencidas</option>
      <option value="upcoming">Próximos vencimientos</option>
      <option value="cancelled">Canceladas</option>
    </SelectField>
  );
}
