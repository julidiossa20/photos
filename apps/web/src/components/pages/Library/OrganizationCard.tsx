import type { OrganizationEntry } from '@photos/shared';
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { canManageLibrary } from '../../../services/api';
import { Button } from '../../core/Button';
import { Icon } from '../../core/Icon';
import styles from './AlbumsPage.module.css';
import { MediaImage } from './MediaImage';
import type { OrganizationAction } from './OrganizationDialog';
import { organizationUrl } from './OrganizationNavigation';

export function OrganizationCard({
  item,
  selected,
  showPath,
  list,
  onToggle,
  onAction,
}: {
  item: OrganizationEntry;
  selected: boolean;
  showPath: boolean;
  list: boolean;
  onToggle(): void;
  onAction(action: OrganizationAction): void;
}) {
  const admin = canManageLibrary();
  const manage = admin || item.canOrganize;
  const folder = item.kind === 'folder';
  const menu = useRef<HTMLDetailsElement>(null);
  const target = folder
    ? organizationUrl(item.id)
    : `/library?album=${item.id}`;
  function choose(action: OrganizationAction) {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
    onAction(action);
  }
  return (
    <article className={styles.album}>
      {manage && (
        <label className={styles.selection}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            aria-label={`Seleccionar ${item.name}`}
          />
        </label>
      )}
      <Link to={target} className={styles.albumLink} aria-label={item.name}>
        <div className={styles.cover} aria-hidden="true">
          {item.coverId ? (
            <MediaImage id={item.coverId} kind="thumbnail" alt="" lazy />
          ) : (
            <Icon name={folder ? 'folder' : 'albums'} />
          )}
        </div>
        <div className={styles.caption}>
          <strong>{item.name}</strong>
          <span>
            {folder
              ? `${item.folderCount} ${item.folderCount === 1 ? 'carpeta' : 'carpetas'} · ${item.albumCount} ${item.albumCount === 1 ? 'álbum' : 'álbumes'}`
              : item.smart
                ? 'Álbum inteligente'
                : `${item.count} ${item.count === 1 ? 'elemento' : 'elementos'}`}
          </span>
          {showPath && (
            <span>
              {['Álbumes', ...item.path.map(({ name }) => name)].join(' / ')}
            </span>
          )}
          {list && item.description && <span>{item.description}</span>}
          {list && (
            <span>
              Actualizado el {new Date(item.updatedAt).toLocaleDateString('es')}
            </span>
          )}
        </div>
      </Link>
      {manage && (
        <details
          ref={menu}
          className={styles.actions}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary aria-label={`Opciones de ${item.name}`}>
            <Icon name="more" />
          </summary>
          <div className={styles.menu}>
            {!folder && !item.smart && (
              <Link to={`${target}&add=1`}>Añadir fotos y vídeos</Link>
            )}
            <Button
              type="button"
              variant="subtle"
              onClick={() => choose({ action: 'edit', item })}
            >
              Editar
            </Button>
            <Button
              type="button"
              variant="subtle"
              onClick={() => choose({ action: 'move', items: [item] })}
            >
              Mover
            </Button>
            {admin && (
              <Button
                type="button"
                variant="danger"
                onClick={() => choose({ action: 'remove', item })}
              >
                Eliminar {folder ? 'carpeta' : 'álbum'}
              </Button>
            )}
          </div>
        </details>
      )}
    </article>
  );
}
