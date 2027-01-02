import type { DocumentDateCriterion } from '@photos/shared';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import { Link } from 'react-router-dom';
import { format, sizeLabel } from '../../../documentLabels';
import { relevantDate, shortDate } from './chronology';
import { type CardProps, DocumentThumb, stateLabel } from './DocumentCard';

export type SortKey = 'name' | 'type' | 'date' | 'size';
const dateHeaders: Record<DocumentDateCriterion, string> = {
  document: 'Fecha documental',
  added: 'Incorporado',
  expiry: 'Vencimiento',
};

function SortHeader({
  label,
  sort,
  order,
  setOrder,
}: {
  label: string;
  sort: SortKey | undefined;
  order: string;
  setOrder: (order: string) => void;
}) {
  if (!sort) return <th scope="col">{label}</th>;
  const active = order === sort || (sort === 'date' && order === 'recent');
  return (
    <th scope="col" aria-sort={active ? 'descending' : undefined}>
      <button
        type="button"
        onClick={() => setOrder(sort)}
        title={`Ordenar por ${label.toLowerCase()}`}
      >
        {label}
        {active && <Icon name="down" />}
      </button>
    </th>
  );
}

/** List layout: one row per document; on phones each row stacks as a card. */
export function DocumentTable({
  rows,
  order,
  setOrder,
  sortable,
  criterion,
  selecting,
}: {
  rows: Omit<CardProps, 'criterion' | 'selecting'>[];
  order: string;
  setOrder: (order: string) => void;
  sortable: boolean;
  criterion: DocumentDateCriterion;
  selecting: boolean;
}) {
  const sort = (key: SortKey) => (sortable ? key : undefined);
  return (
    <div className="documents-table-wrap">
      <table className="documents-table">
        <thead>
          <tr>
            {selecting && (
              <th scope="col">
                <span className="visually-hidden">Selección</span>
              </th>
            )}
            <SortHeader
              label="Nombre"
              sort={sort('name')}
              order={order}
              setOrder={setOrder}
            />
            <SortHeader
              label="Tipo"
              sort={sort('type')}
              order={order}
              setOrder={setOrder}
            />
            <SortHeader
              label={dateHeaders[criterion]}
              sort={sort('date')}
              order={order}
              setOrder={setOrder}
            />
            <SortHeader
              label="Tamaño"
              sort={sort('size')}
              order={order}
              setOrder={setOrder}
            />
            <th scope="col">Anexos</th>
            <th scope="col">Estado</th>
            <th scope="col">
              <span className="visually-hidden">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <DocumentRow
              key={row.item.id}
              {...row}
              criterion={criterion}
              selecting={selecting}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DocumentRow({
  item,
  admin,
  from,
  criterion,
  selecting,
  checked,
  selectionFull,
  select,
  toggleFavorite,
  open,
}: CardProps) {
  const annexes = item.annexOf
    ? `Anexo de ${item.parentName ?? 'otro documento'}`
    : item.annexCount
      ? String(item.annexCount)
      : '—';
  return (
    <tr data-id={item.id} data-checked={checked}>
      {selecting && (
        <td>
          {item.canOrganize && (
            <input
              aria-label={`Seleccionar ${item.name}`}
              type="checkbox"
              checked={checked}
              disabled={selectionFull && !checked}
              onChange={(event) => select(event.target.checked)}
            />
          )}
        </td>
      )}
      <td className="documents-table-name">
        <Link
          to={`/view/${item.id}`}
          state={{ from }}
          onClick={open}
          title={item.name}
        >
          <DocumentThumb item={item} admin={admin} />
          <span>{item.name}</span>
        </Link>
      </td>
      <td data-label="Tipo">{format(item)}</td>
      <td data-label={dateHeaders[criterion]}>
        {shortDate(relevantDate(item, criterion)) || '—'}
      </td>
      <td data-label="Tamaño">{sizeLabel(item.size)}</td>
      <td data-label="Anexos">
        {annexes !== '—' && <Icon name="attach" />} {annexes}
      </td>
      <td data-label="Estado">{stateLabel(item) || 'Disponible'}</td>
      <td>
        {item.state === 'published' && !item.trashed && (
          <IconButton
            icon="favorite"
            label={
              item.favorite
                ? `Quitar ${item.name} de Favoritos`
                : `Añadir ${item.name} a Favoritos`
            }
            aria-pressed={item.favorite}
            onClick={toggleFavorite}
          />
        )}
      </td>
    </tr>
  );
}
