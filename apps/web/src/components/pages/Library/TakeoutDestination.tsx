import type { MediaTag, TakeoutPreview } from '@photos/shared';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { CollectionPicker } from './CollectionPicker';
import styles from './LibraryUpload.module.css';
import { TagPicker } from './TagPicker';

import type { Dispatch, SetStateAction } from 'react';

export function TakeoutDestination({
  destination,
  setDestination,
  albumIds,
  setAlbumIds,
  tags,
  setTags,
  busy,
  uploading,
  running,
  preview,
  newAlbumName,
  setNewAlbumName,
}: {
  destination: 'photos' | 'album' | 'new' | 'folders';
  setDestination: Dispatch<
    SetStateAction<'photos' | 'album' | 'new' | 'folders'>
  >;
  albumIds: string[];
  setAlbumIds: Dispatch<SetStateAction<string[]>>;
  tags: MediaTag[];
  setTags: (tags: MediaTag[]) => void;
  busy: boolean;
  uploading: boolean;
  running: boolean;
  preview?: TakeoutPreview;
  newAlbumName: string;
  setNewAlbumName: (name: string) => void;
}) {
  return (
    <fieldset
      className={styles.destination}
      disabled={busy || uploading || running}
    >
      <legend>Destino de la importación</legend>
      <FieldHelp
        label="destino de la importación"
        text="Todos los archivos se incorporan a Fotografías. Si también los añades a un álbum, sus miembros podrán verlos según los permisos de ese álbum."
      />
      <label>
        <input
          type="radio"
          name="import-destination"
          checked={destination === 'photos'}
          onChange={() => {
            setDestination('photos');
            setAlbumIds([]);
          }}
        />{' '}
        Solo en Fotografías
      </label>
      <label>
        <input
          type="radio"
          name="import-destination"
          checked={destination === 'album'}
          onChange={() => setDestination('album')}
        />{' '}
        Añadir a álbumes existentes
      </label>
      {destination === 'album' && (
        <CollectionPicker
          disabled={busy}
          choice={{
            kind: 'album',
            selected: albumIds,
            memberships: [],
            onToggle: (id) =>
              setAlbumIds((ids) =>
                ids.includes(id)
                  ? ids.filter((value) => value !== id)
                  : [...ids, id],
              ),
          }}
        />
      )}
      <label>
        <input
          type="radio"
          name="import-destination"
          checked={destination === 'new'}
          onChange={() => {
            setDestination('new');
            setNewAlbumName('');
          }}
        />{' '}
        Crear un álbum
      </label>
      {destination === 'new' && (
        <label>
          Nombre del nuevo álbum
          <input
            value={newAlbumName}
            maxLength={120}
            onChange={(event) => setNewAlbumName(event.currentTarget.value)}
          />
        </label>
      )}
      {!!preview?.groups?.length && (
        <label>
          <input
            type="radio"
            name="import-destination"
            checked={destination === 'folders'}
            onChange={() => setDestination('folders')}
          />
          Conservar la estructura como carpetas virtuales y álbumes
        </label>
      )}
      {destination === 'folders' && (
        <details open>
          <summary>{preview?.groupCount} álbumes propuestos</summary>
          <ul>
            {preview?.groups?.map(([path, count]) => (
              <li key={path}>
                {path} · {count} archivos
              </li>
            ))}
          </ul>
          <p>
            Photos creará la estructura al confirmar. Si un nombre ya existe,
            elige otro destino.
          </p>
        </details>
      )}
      {destination === 'album' && (
        <p>Añadir archivos a un álbum existente puede ampliar quién los ve.</p>
      )}
      <TagPicker selected={tags} onChange={setTags} />
    </fieldset>
  );
}
