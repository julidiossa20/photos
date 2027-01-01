import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { api } from '../../../services/api';

type Resource = { url: string; image: HTMLImageElement };
function failureReason(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  if (status === 401 || status === 403)
    return 'Esta foto ya no está autorizada para este recuerdo.';
  if (status === 404 || status === 410) return 'La foto ya no está disponible.';
  if (status === 429 || (status !== undefined && status >= 500))
    return 'El servidor no pudo preparar la vista previa.';
  if (
    status === undefined &&
    typeof navigator !== 'undefined' &&
    !navigator.onLine
  )
    return 'No hay conexión con el servidor.';
  if (error instanceof Error && error.message === 'Tipo de imagen inesperado')
    return 'El formato de esta foto no se puede mostrar.';
  return 'No se pudo cargar el recuerdo.';
}
type Props = {
  id: string;
  next: string | undefined;
  special: string | undefined;
  onResult?(id: string, ok: boolean): void;
  playing: boolean;
};
export function SlideImage({ id, next, special, playing, onResult }: Props) {
  const report = useEffectEvent((key: string, ok: boolean) =>
    onResult?.(key, ok),
  );
  const [ready, setReady] = useState('');
  const [visible, setVisible] = useState<string>();
  const [failure, setFailure] = useState<{ id: string; reason: string }>();
  const cache = useRef(new Map<string, Resource>());
  useEffect(() => {
    const entries = cache.current;
    return () => {
      for (const entry of entries.values()) URL.revokeObjectURL(entry.url);
      entries.clear();
    };
  }, []);
  useEffect(() => {
    const request = new AbortController();
    const signal = request.signal;
    const entries = cache.current;
    async function decode(
      candidate: string,
      size: 'preview' | 'thumbnail' = 'preview',
    ) {
      const known = entries.get(candidate);
      if (known) return known;
      const blob = special
        ? await api.memoryImage(special, candidate, signal, size)
        : await api.getDerivative(candidate, size, signal);
      signal.throwIfAborted();
      if (blob.type && !blob.type.startsWith('image/'))
        throw new Error('Tipo de imagen inesperado');
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        signal.throwIfAborted();
        const resource = { url, image };
        entries.set(candidate, resource);
        return resource;
      } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
      }
    }
    async function load() {
      setFailure(undefined);
      try {
        const active = await decode(id).catch(async (error) => {
          signal.throwIfAborted();
          const status = (error as { status?: number } | null)?.status;
          if (status === 401 || status === 403) throw error;
          if (!status || status >= 500 || status === 429) {
            await new Promise((resolve) => setTimeout(resolve, 450));
            signal.throwIfAborted();
            try {
              return await decode(id);
            } catch (retryError) {
              signal.throwIfAborted();
              const retryStatus = (retryError as { status?: number } | null)
                ?.status;
              if (retryStatus === 401 || retryStatus === 403) throw retryError;
            }
          }
          return decode(id, 'thumbnail');
        });
        if (signal.aborted) return;
        setVisible(active.url);
        setReady(id);
        report(id, true);
        setFailure(undefined);
        for (const [key, asset] of entries) {
          if (key !== id && key !== next) {
            entries.delete(key);
            URL.revokeObjectURL(asset.url);
          }
        }
        if (playing && next && next !== id)
          await decode(next).catch(() => undefined);
      } catch (error) {
        if (!signal.aborted) {
          setFailure({ id, reason: failureReason(error) });
          report(id, false);
        }
      }
    }
    void load();
    return () => request.abort();
  }, [id, special, next, playing]);
  if (failure?.id === id)
    return <p role="status">{failure.reason} Avanza a la siguiente foto.</p>;
  return visible ? (
    <>
      {ready !== id && <span role="status">Cargando…</span>}
      <img className="backdrop" src={visible} alt="" aria-hidden="true" />
      <img
        key={visible}
        className="foreground"
        src={visible}
        alt="Recuerdo familiar"
        onLoad={(event) => {
          const img = event.currentTarget;
          img.dataset.shape =
            img.naturalWidth / img.naturalHeight >= 1.15 ? 'wide' : 'tall';
        }}
      />
    </>
  ) : (
    <span role="status">Cargando recuerdo…</span>
  );
}
