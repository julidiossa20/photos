import type { DocumentDateCriterion, DocumentItem } from '@photos/shared';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import { Link } from 'react-router-dom';
import { format, sizeLabel } from '../../../documentLabels';
import { DocumentImage } from '../../views/DocumentImage';
import { relevantDate, shortDate } from './chronology';
import { ExpiryBadge } from './ExpiryBadge';

export type CardProps = {
  item: DocumentItem;
  admin: boolean;
  from: string;
  criterion: DocumentDateCriterion;
  selecting: boolean;
  checked: boolean;
  selectionFull: boolean;
  select: (checked: boolean) => void;
  toggleFavorite: () => void;
  open: () => void;
};

const previewable = (item: DocumentItem, admin: boolean) =>
  Boolean(item.pageCount) &&
  !item.trashed &&
  (item.state === 'published' || (admin && item.state === 'pending'));

export function DocumentThumb({
  item,
  admin,
}: {
  item: DocumentItem;
  admin: boolean;
}) {
  return (
    <span className={`documents-preview format-${format(item).toLowerCase()}`}>
      {previewable(item, admin) ? (
        <DocumentImage
          id={item.id}
          asset="pages/1"
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : (
        <>
          <Icon name={item.mime.startsWith('image/') ? 'photos' : 'document'} />
          <small>{format(item)}</small>
        </>
      )}
    </span>
  );
}

export function AnnexHint({ item }: { item: DocumentItem }) {
  if (item.annexOf)
    return (
      <small className="documents-annex-hint">
        <Icon name="attach" /> Anexo de {item.parentName ?? 'otro documento'}
      </small>
    );
  if (!item.annexCount) return null;
  return (
    <small
      className="documents-annex-hint"
      title={`${item.annexCount} documentos anexos`}
    >
      <Icon name="attach" />{' '}
      {item.annexCount === 1 ? '1 anexo' : `${item.annexCount} anexos`}
    </small>
  );
}

export function stateLabel(item: DocumentItem) {
  return item.state === 'pending'
    ? 'Pendiente'
    : item.state === 'rejected'
      ? 'Rechazado'
      : item.processing === 'pending' || item.processing === 'queued'
        ? 'Preparando'
        : item.processing === 'failed'
          ? 'Sin vista previa'
          : '';
}

/** Compact card: preview, name clamped by density, relevant date and indicators. */
export function DocumentCard({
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
  const date = shortDate(relevantDate(item, criterion));
  const status = stateLabel(item);
  return (
    <li className="documents-item" data-id={item.id} data-checked={checked}>
      <Link
        className="documents-item-open"
        to={`/view/${item.id}`}
        state={{ from }}
        onClick={open}
        title={item.name}
      >
        <DocumentThumb item={item} admin={admin} />
        <span className="documents-item-text">
          <strong className="documents-item-name">{item.name}</strong>
          <small>
            {date ? `${date} · ` : ''}
            {format(item)} · {sizeLabel(item.size)}
          </small>
          <AnnexHint item={item} />
          {item.expiresOn && !item.trashed && criterion !== 'expiry' && (
            <ExpiryBadge date={item.expiresOn} />
          )}
          {item.snippet && (
            <span className="documents-snippet">{item.snippet}</span>
          )}
          {status && <small className="documents-item-status">{status}</small>}
        </span>
      </Link>
      <div className="documents-item-actions">
        {selecting && item.canOrganize && (
          <input
            aria-label={`Seleccionar ${item.name}`}
            type="checkbox"
            checked={checked}
            disabled={selectionFull && !checked}
            onChange={(event) => select(event.target.checked)}
          />
        )}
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
      </div>
    </li>
  );
}
