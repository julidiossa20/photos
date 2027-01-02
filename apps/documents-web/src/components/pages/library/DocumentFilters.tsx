import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import type { SetURLSearchParams } from 'react-router-dom';
import { organizationLabels } from '../../../documentLabels';

const formats: [string, string][] = [
  ['application/pdf', 'PDF'],
  ['image/jpeg', 'JPEG'],
  ['image/png', 'PNG'],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Word',
  ],
  [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Excel',
  ],
  [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'PowerPoint',
  ],
  ['text/plain', 'TXT'],
  ['text/csv', 'CSV'],
];
const expiryLabels: Record<string, string> = {
  expired: 'Vencidos',
  soon: 'Vencen pronto',
  any: 'Con vencimiento',
};

/** Filters stored in the address so a filtered view can be shared or restored. */
export const filterKeys = [
  'format',
  'tag',
  'dateFrom',
  'dateTo',
  'addedFrom',
  'addedTo',
  'favorite',
  'organization',
  'expiry',
] as const;

/** Readable chip text for an active filter. */
export function filterLabel(key: string, value: string) {
  switch (key) {
    case 'format':
      return `Formato: ${formats.find(([mime]) => mime === value)?.[1] ?? value}`;
    case 'tag':
      return `Etiqueta: ${value}`;
    case 'dateFrom':
      return `Fecha documental desde ${value}`;
    case 'dateTo':
      return `Fecha documental hasta ${value}`;
    case 'addedFrom':
      return `Incorporado desde ${value}`;
    case 'addedTo':
      return `Incorporado hasta ${value}`;
    case 'favorite':
      return 'Solo favoritos';
    case 'organization':
      return (
        organizationLabels[value as keyof typeof organizationLabels] ?? value
      );
    case 'expiry':
      return expiryLabels[value] ?? value;
    default:
      return value;
  }
}

function DateField({
  name,
  label,
  params,
}: {
  name: string;
  label: string;
  params: URLSearchParams;
}) {
  return (
    <label>
      {label}{' '}
      <input name={name} type="date" defaultValue={params.get(name) ?? ''} />
    </label>
  );
}

export function DocumentFilters({
  params,
  setParams,
  close,
}: {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  close: () => void;
}) {
  return (
    <form
      className="documents-filters"
      aria-label="Filtros"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = new URLSearchParams(params);
        for (const key of filterKeys) {
          const value = String(data.get(key) ?? '').trim();
          if (value) next.set(key, value);
          else next.delete(key);
        }
        for (const key of ['offset', 'from', 'cursor']) next.delete(key);
        setParams(next);
        close();
      }}
    >
      <label>
        Formato{' '}
        <select name="format" defaultValue={params.get('format') ?? ''}>
          <option value="">Todos</option>
          {formats.map(([mime, label]) => (
            <option key={mime} value={mime}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Etiqueta{' '}
        <input
          name="tag"
          defaultValue={params.get('tag') ?? ''}
          maxLength={80}
        />
      </label>
      <DateField
        name="dateFrom"
        label="Fecha documental desde"
        params={params}
      />
      <DateField name="dateTo" label="Fecha documental hasta" params={params} />
      <DateField name="addedFrom" label="Incorporado desde" params={params} />
      <DateField name="addedTo" label="Incorporado hasta" params={params} />
      <label>
        Estado de organización{' '}
        <select
          name="organization"
          defaultValue={params.get('organization') ?? ''}
        >
          <option value="">Todos</option>
          {Object.entries(organizationLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Vencimiento{' '}
        <select name="expiry" defaultValue={params.get('expiry') ?? ''}>
          <option value="">Todos</option>
          {Object.entries(expiryLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="documents-filters-check">
        <input
          type="checkbox"
          name="favorite"
          value="1"
          defaultChecked={params.get('favorite') === '1'}
        />
        Solo favoritos
      </label>
      <div className="documents-actions">
        <Button variant="secondary">
          <Icon name="check" /> Aplicar filtros
        </Button>
        <Button variant="subtle" type="button" onClick={close}>
          Cerrar
        </Button>
      </div>
    </form>
  );
}

/** Active filters as removable chips; the folder and the view stay in place. */
export function FilterChips({
  params,
  setParams,
}: {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
}) {
  const active = filterKeys.flatMap((key) => {
    const value = params.get(key);
    return value ? [[key, value] as const] : [];
  });
  if (!active.length) return null;
  function remove(keys: readonly string[]) {
    const next = new URLSearchParams(params);
    for (const key of [...keys, 'offset', 'from', 'cursor']) next.delete(key);
    setParams(next);
  }
  return (
    <ul className="documents-chips" aria-label="Filtros activos">
      {active.map(([key, value]) => (
        <li key={key}>
          <span>{filterLabel(key, value)}</span>
          <button
            type="button"
            aria-label={`Quitar filtro ${filterLabel(key, value)}`}
            title="Quitar filtro"
            onClick={() => remove([key])}
          >
            <Icon name="close" />
          </button>
        </li>
      ))}
      <li>
        <Button variant="subtle" onClick={() => remove(filterKeys)}>
          Limpiar filtros
        </Button>
      </li>
    </ul>
  );
}
