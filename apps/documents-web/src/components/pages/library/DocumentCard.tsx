import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { Link } from 'react-router-dom';
import { api } from '../../../api';
import { format, sizeLabel } from '../../../documentLabels';
import { ExpiryBadge, expiryDate } from './ExpiryBadge';

import type { DocumentItem } from '@photos/shared';

export function DocumentCard({
  item,
  admin,
  from,
  previous,
  next,
  checked,
  selectionFull,
  select,
  toggleFavorite,
}: {
  item: DocumentItem;
  admin: boolean;
  from: string;
  previous?: string;
  next?: string;
  checked: boolean;
  selectionFull: boolean;
  select: (checked: boolean) => void;
  toggleFavorite: () => void;
}) {
  return (
    <li className="documents-item" key={item.id}>
      <Link
        className="documents-item-open"
        to={`/view/${item.id}`}
        state={{
          from,
          previous,
          next,
        }}
      >
        <span
          className={`documents-preview format-${format(item).toLowerCase()}`}
        >
          {item.pageCount &&
          !item.trashed &&
          (item.state === 'published' ||
            (admin && item.state === 'pending')) ? (
            <img
              src={api.documentUrl(item.id, 'pages/1')}
              alt=""
              loading="lazy"
            />
          ) : (
            <>
              <Icon
                name={item.mime.startsWith('image/') ? 'photos' : 'document'}
              />
              <small>{format(item)}</small>
            </>
          )}
        </span>
        <span className="documents-item-text">
          <strong>{item.name}</strong>
          <small>
            {format(item)} · {sizeLabel(item.size)}
            {item.expiresOn && ` · vence ${expiryDate(item.expiresOn)}`}
          </small>
          {item.expiresOn && !item.trashed && (
            <ExpiryBadge date={item.expiresOn} />
          )}
          {item.snippet && (
            <span className="documents-snippet">{item.snippet}</span>
          )}
          {(item.processing === 'pending' || item.processing === 'queued') && (
            <small>Preparando la vista previa y la búsqueda</small>
          )}
          {item.processing === 'failed' && (
            <small>Vista previa no disponible</small>
          )}
        </span>
      </Link>
      <div className="documents-item-actions">
        {item.canOrganize && (
          <input
            aria-label={`Seleccionar ${item.name}`}
            type="checkbox"
            checked={checked}
            disabled={selectionFull && !checked}
            onChange={(event) => select(event.target.checked)}
          />
        )}
        {item.state === 'published' && !item.trashed && (
          <Button
            variant="subtle"
            type="button"
            aria-label={`Favorito: ${item.name}`}
            aria-pressed={item.favorite}
            onClick={toggleFavorite}
          >
            <Icon name="favorite" />
          </Button>
        )}
        {item.state !== 'published' && (
          <small>{item.state === 'pending' ? 'Pendiente' : 'Rechazado'}</small>
        )}
      </div>
    </li>
  );
}
