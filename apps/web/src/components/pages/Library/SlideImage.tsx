import { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api';

type Resource = { url: string; image: HTMLImageElement };
type Props = {
  id: string;
  next: string | undefined;
  special: string | undefined;
  playing: boolean;
};
export function SlideImage({ id, next, special, playing }: Props) {
  const [visible, setVisible] = useState<string>();
  const [failed, setFailed] = useState(false);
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
    async function decode(candidate: string) {
      const known = entries.get(candidate);
      if (known) return known;
      const blob = special
        ? await api.memoryImage(special, candidate, signal)
        : await api.getDerivative(candidate, 'preview', signal);
      signal.throwIfAborted();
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
      try {
        const active = await decode(id);
        if (signal.aborted) return;
        setVisible(active.url);
        setFailed(false);
        for (const [key, asset] of entries) {
          if (key !== id && key !== next) {
            entries.delete(key);
            URL.revokeObjectURL(asset.url);
          }
        }
        if (playing && next && next !== id)
          await decode(next).catch(() => undefined);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => request.abort();
  }, [id, special, next, playing]);
  if (failed)
    return (
      <p role="status">
        No se pudo cargar el recuerdo. Avanza a la siguiente foto.
      </p>
    );
  return visible ? (
    <>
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
