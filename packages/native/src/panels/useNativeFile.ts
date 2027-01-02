import { useEffect, useRef, useState } from 'react';
import { isNative, nativeErrorCode, on } from '../plugins/core';
import { type DownloadProgress, PhotosFiles } from '../plugins/photosFiles';
import { actionError } from './transferState';

export type NativeFileRequest = {
  url: string;
  fileName: string;
  mimeType: string;
};

/**
 * Authenticated downloads, opening and sharing through Android. Files are
 * only written to shared storage when the person presses "Descargar".
 */
export function useNativeFile() {
  const [progress, setProgress] = useState<{ bytes: number; total: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ uri: string; mimeType: string }>();
  const active = useRef<string>(undefined);

  useEffect(() => {
    if (!isNative()) return;
    return on<DownloadProgress>(PhotosFiles, 'downloadProgress', (data) => {
      if (data.url === active.current)
        setProgress({ bytes: data.bytes, total: data.total });
    });
  }, []);

  async function run(
    url: string,
    action: () => Promise<void>,
    failure: string,
  ) {
    if (busy) return;
    active.current = url;
    setBusy(true);
    setError('');
    setProgress(undefined);
    try {
      await action();
    } catch (reason) {
      setError(actionError(nativeErrorCode(reason), failure));
    } finally {
      active.current = undefined;
      setBusy(false);
      setProgress(undefined);
    }
  }

  return {
    busy,
    error,
    progress,
    saved,
    download: (file: NativeFileRequest) =>
      run(
        file.url,
        async () => {
          setSaved(undefined);
          const { uri } = await PhotosFiles.download({
            ...file,
            authenticated: true,
          });
          setSaved({ uri, mimeType: file.mimeType });
        },
        'No se pudo descargar el archivo.',
      ),
    share: (file: NativeFileRequest) =>
      run(
        file.url,
        () => PhotosFiles.shareRemote(file),
        'No se pudo compartir el archivo.',
      ),
    open: () =>
      saved
        ? PhotosFiles.open(saved).catch((reason: unknown) =>
            setError(
              actionError(
                nativeErrorCode(reason),
                'No hay ninguna aplicación para abrir este archivo.',
              ),
            ),
          )
        : Promise.resolve(),
  };
}
