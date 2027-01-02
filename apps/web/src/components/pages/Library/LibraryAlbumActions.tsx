import type { Album, FolderReference } from '@photos/shared';
import { canManageLibrary } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Icon } from '../../core/Icon';
import { AlbumActions } from './AlbumActions';

export function LibraryAlbumActions({
  albumId,
  album,
  albumPath,
  adding,
  manage,
  organizeAlbum,
  busy,
  showRules,
  automaticCover,
  updateAlbum,
}: {
  albumId?: string;
  album?: Album;
  albumPath: FolderReference[];
  adding: boolean;
  manage: boolean;
  organizeAlbum: boolean;
  busy: boolean;
  showRules: () => void;
  automaticCover: () => void;
  updateAlbum: (album: Album, message: string) => void;
}) {
  return (
    <>
      {' '}
      {albumId &&
        album &&
        !album.rules &&
        !adding &&
        (manage || album.canOrganize) && (
          <ButtonLink
            to={`/library?album=${encodeURIComponent(albumId)}&add=1`}
          >
            <Icon name="plus" /> Añadir fotos y vídeos
          </ButtonLink>
        )}
      {album?.rules && canManageLibrary() && (
        <Button variant="secondary" onClick={showRules}>
          Editar reglas
        </Button>
      )}
      {manage && album?.customCoverId && !adding && (
        <Button variant="secondary" disabled={busy} onClick={automaticCover}>
          Usar portada automática
        </Button>
      )}
      {album && !adding && (manage || organizeAlbum) && (
        <AlbumActions album={album} path={albumPath} onUpdated={updateAlbum} />
      )}
    </>
  );
}
