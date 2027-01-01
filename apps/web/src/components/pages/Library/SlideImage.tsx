import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { api } from '../../../services/api';

type Size = 'preview' | 'thumbnail';
const deadline = 30_000;
const unreadable = 'Tipo de imagen inesperado';

function statusOf(error: unknown) {
  return (error as { status?: number } | null)?.status;
}
function denied(error: unknown) {
  const status = statusOf(error);
  return status === 401 || status === 403;
}
function failureReason(error: unknown) {
  const status = statusOf(error);
  if (status === 401 || status === 403)
    return 'Esta foto ya no está autorizada para este recuerdo.';
  if (status === 404 || status === 410)
    return 'La vista previa de esta foto no está disponible.';
  if (status === 429 || (status !== undefined && status >= 500))
    return 'El servidor no pudo preparar la vista previa.';
  if (
    status === undefined &&
    typeof navigator !== 'undefined' &&
    !navigator.onLine
  )
    return 'No hay conexión con el servidor.';
  if (error instanceof Error && error.message === unreadable)
    return 'El formato de esta foto no se puede mostrar.';
  return 'No se pudo cargar esta foto.';
}
// onload/onerror is more reliable than decode(), which some browsers reject
// for images that would still render.
function probe(url: string) {
  return new Promise<void>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(unreadable));
    image.src = url;
  });
}
function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, milliseconds);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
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
  const [shown, setShown] = useState<{ id: string; url: string }>();
  const [failure, setFailure] = useState<{ id: string; reason: string }>();
  // Downloads share one lifetime so preloading and slide changes never abort
  // the image that is about to be displayed.
  const lifetime = useRef<AbortController>(undefined);
  const assets = useRef(new Map<string, Promise<string>>());
  const urls = useRef(new Map<string, string>());
  const upcoming = useRef(next);
  useEffect(() => {
    upcoming.current = next;
  }, [next]);

  useEffect(() => {
    const active = new AbortController();
    const pending = assets.current;
    const created = urls.current;
    lifetime.current = active;
    return () => {
      active.abort();
      for (const url of created.values()) URL.revokeObjectURL(url);
      created.clear();
      pending.clear();
    };
  }, []);

  function asset(candidate: string, size: Size) {
    const key = `${size}:${candidate}`;
    const pending = assets.current;
    const known = pending.get(key);
    if (known) return known;
    const signal = lifetime.current?.signal ?? AbortSignal.abort();
    const created = urls.current;
    const download = special
      ? api.memoryImage(special, candidate, signal, size, deadline)
      : api.getDerivative(candidate, size, signal, deadline);
    const promise = download.then(async (blob) => {
      if (blob.type && !blob.type.startsWith('image/'))
        throw new Error(unreadable);
      const url = URL.createObjectURL(blob);
      try {
        await probe(url);
        signal.throwIfAborted();
      } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
      }
      created.set(key, url);
      return url;
    });
    pending.set(key, promise);
    promise.catch(() => {
      if (pending.get(key) === promise) pending.delete(key);
    });
    return promise;
  }

  function prune(keep: (string | undefined)[]) {
    for (const [key, url] of urls.current) {
      if (keep.includes(key.slice(key.indexOf(':') + 1))) continue;
      URL.revokeObjectURL(url);
      urls.current.delete(key);
      assets.current.delete(key);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new slide or show starts a load; the helpers read refs.
  useEffect(() => {
    const current = new AbortController();
    const signal = current.signal;
    async function show(size: Size) {
      const url = await asset(id, size);
      signal.throwIfAborted();
      setShown({ id, url });
      setFailure(undefined);
      report(id, true);
      prune([id, upcoming.current]);
    }
    function fail(error: unknown) {
      if (denied(error)) {
        setShown(undefined);
        prune([]);
      }
      setFailure({ id, reason: failureReason(error) });
      report(id, false);
    }
    async function load() {
      setFailure(undefined);
      try {
        await show('preview');
        return;
      } catch (error) {
        if (signal.aborted) return;
        if (denied(error)) return fail(error);
      }
      let fallback = false;
      try {
        await show('thumbnail');
        fallback = true;
      } catch (error) {
        if (signal.aborted) return;
        if (denied(error)) return fail(error);
      }
      // One delayed attempt only: the server requeues missing previews.
      try {
        await wait(fallback ? 6000 : 2500, signal);
        await show('preview');
      } catch (error) {
        if (!signal.aborted && (!fallback || denied(error))) fail(error);
      }
    }
    void load();
    return () => current.abort();
  }, [id, special]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: asset reads refs and the show is fixed per instance.
  useEffect(() => {
    if (!playing || !next || next === id || shown?.id !== id) return;
    void asset(next, 'preview').catch(() => undefined);
  }, [playing, next, id, shown?.id]);

  return (
    <>
      {shown && (
        <>
          <img className="backdrop" src={shown.url} alt="" aria-hidden="true" />
          <img
            key={shown.url}
            className="foreground"
            src={shown.url}
            alt="Recuerdo familiar"
            onLoad={(event) => {
              const img = event.currentTarget;
              img.dataset.shape =
                img.naturalWidth / img.naturalHeight >= 1.15 ? 'wide' : 'tall';
            }}
          />
        </>
      )}
      {failure?.id === id ? (
        <span role="status" data-notice="">
          {failure.reason}
          {playing ? ' Continuará con la siguiente.' : ''}
        </span>
      ) : (
        shown?.id !== id && (
          <span role="status" data-notice={shown ? '' : undefined}>
            {shown ? 'Cargando…' : 'Cargando recuerdo…'}
          </span>
        )
      )}
    </>
  );
}
