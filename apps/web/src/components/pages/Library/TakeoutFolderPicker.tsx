import { useState } from 'react';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryUpload.module.css';

function selectedTakeoutFiles(files: FileList | null) {
  return Array.from(files ?? []).flatMap((file) => {
    const segments = file.webkitRelativePath.split('/');
    const group = segments.findIndex((part) =>
      /^google (fotos|photos)$/i.test(part.normalize('NFKC')),
    );
    if (group < 0 || !/\.(?:jpe?g|png|mp4|json)$/i.test(file.name)) return [];
    const start = segments[group - 1] === 'Takeout' ? group - 1 : group;
    return [{ file, path: segments.slice(start).join('/') }];
  });
}

export function TakeoutFolderPicker({
  disabled,
  onUpload,
}: {
  disabled: boolean;
  onUpload: (body: FormData) => Promise<boolean>;
}) {
  const [files, setFiles] = useState<ReturnType<typeof selectedTakeoutFiles>>(
    [],
  );
  const [selected, setSelected] = useState(false);
  const originals = files.filter(({ file }) => !/\.json$/i.test(file.name));
  const total = files.reduce((bytes, { file }) => bytes + file.size, 0);
  const tooLarge = files.length > 50_000 || total > 16 * 1024 ** 3;
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || tooLarge || !originals.length) return;
        const body = new FormData();
        for (const { file, path } of files)
          body.append(`file:${encodeURIComponent(path)}`, file, file.name);
        void onUpload(body).then((accepted) => {
          if (accepted) {
            setFiles([]);
            setSelected(false);
          }
        });
      }}
    >
      <label htmlFor="takeout-folder">Seleccionar carpeta de Takeout</label>
      <input
        id="takeout-folder"
        type="file"
        webkitdirectory=""
        multiple
        disabled={disabled}
        onChange={(event) => {
          setSelected(Boolean(event.currentTarget.files?.length));
          setFiles(selectedTakeoutFiles(event.currentTarget.files));
          event.currentTarget.value = '';
        }}
      />
      {selected && !originals.length && (
        <Feedback error>
          Elige la carpeta Takeout o Google Fotos completa con sus fotos o
          vídeos.
        </Feedback>
      )}
      {!!originals.length && (
        <Feedback>
          {originals.length} fotos y vídeos · {files.length - originals.length}{' '}
          JSON ·{' '}
          {new Intl.NumberFormat('es', { maximumFractionDigits: 1 }).format(
            total / 1024 ** 2,
          )}{' '}
          MiB
        </Feedback>
      )}
      {tooLarge && (
        <Feedback error>
          La carga web admite hasta 50.000 archivos y 16 GiB. Puedes usar la
          bandeja del servidor para exportaciones mayores.
        </Feedback>
      )}
      <div className={styles.actions}>
        <Button
          type="submit"
          disabled={disabled || tooLarge || !originals.length}
        >
          Importar carpeta
        </Button>
      </div>
    </form>
  );
}
