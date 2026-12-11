import type { Album, FolderReference } from '@photos/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import styles from './AlbumsPage.module.css';
import {
  type OrganizationAction,
  OrganizationDialog,
} from './OrganizationDialog';
import { organizationUrl } from './OrganizationNavigation';

export function AlbumActions({
  album,
  path,
  onUpdated,
}: {
  album: Album;
  path: FolderReference[];
  onUpdated(value: Album, message: string): void;
}) {
  const [operation, setOperation] = useState<OrganizationAction>();
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const item = {
    ...album,
    kind: 'album' as const,
    path,
    folderCount: 0,
    albumCount: 0,
  };
  function saved(message: string) {
    setOperation(undefined);
    if (operation?.action === 'remove') {
      void navigate(organizationUrl(album.folderId));
      return;
    }
    void api
      .getAlbum(album.id)
      .then((value) => onUpdated(value, message))
      .catch((failure) => setError(errorMessage(failure)));
  }
  return (
    <div className={styles.detailActions}>
      <details>
        <summary aria-label="Opciones del álbum">
          <Icon name="more" /> Opciones
        </summary>
        <div className={styles.menu}>
          <Button
            type="button"
            variant="subtle"
            onClick={() => setOperation({ action: 'edit', item })}
          >
            Editar
          </Button>
          <Button
            type="button"
            variant="subtle"
            onClick={() => setOperation({ action: 'move', items: [item] })}
          >
            Mover
          </Button>
          {canManageLibrary() && (
            <Button
              type="button"
              variant="danger"
              onClick={() => setOperation({ action: 'remove', item })}
            >
              Eliminar álbum
            </Button>
          )}{' '}
        </div>
      </details>
      {error && <Feedback error>{error}</Feedback>}
      {operation && (
        <OrganizationDialog
          operation={operation}
          onClose={() => setOperation(undefined)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
