import { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api';
import type { Playback } from '@photos/shared';
import { MediaImage } from './MediaImage';
import styles from './Memories.module.css';

function SpecialImage({ show, id }: { show: string; id: string }) {
  const [image, setImage] = useState<{ key: string; url: string }>();
  const key = show + id;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void api
      .memoryImage(show, id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setImage({ key, url });
      })
      .catch(() => setImage(undefined));
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [show, id, key]);
  return image?.key === key ? (
    <img src={image.url} alt="Recuerdo especial" />
  ) : null;
}
export function Memories({ preview }: { preview?: Playback }) {
  const [show, setShow] = useState<Playback>(preview ?? { ids: [] });
  const { ids, special, seconds = 6 } = show;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
  );
  const panel = useRef<HTMLElement>(null);
  const start = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (preview) {
      setShow(preview);
      setIndex(0);
      return;
    }
    let request: AbortController | undefined;
    let timer: number;
    function refresh() {
      request?.abort();
      const active = new AbortController();
      request = active;
      window.clearTimeout(timer);
      if (document.hidden) {
        setShow({ ids: [] });
        return;
      }
      setShow((previous) => (previous.special ? { ids: [] } : previous));
      void api
        .memories(active.signal)
        .then((result) => {
          if (active.signal.aborted) return;
          setShow(result);
          setIndex((previous) => previous % Math.max(1, result.ids.length));
          timer = window.setTimeout(refresh, result.expires ?? 30000);
        })
        .catch(() => {
          if (!active.signal.aborted) {
            setShow({ ids: [] });
            timer = window.setTimeout(refresh, 30000);
          }
        });
    }
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [preview]);
  useEffect(() => {
    if (!playing || ids.length < 2) return;
    const timer = setInterval(
      () => setIndex((previous) => (previous + 1) % ids.length),
      seconds * 1000,
    );
    return () => clearInterval(timer);
  }, [playing, ids.length, seconds]);

  const id = ids[index];
  if (!id) return null;
  function move(delta: number) {
    setIndex((previous) => (previous + delta + ids.length) % ids.length);
  }
  return (
    <section
      ref={panel}
      className={styles.banner}
      data-transition={show.transition}
      aria-label="Nuestros recuerdos"
      onTouchStart={(event) => {
        start.current = event.touches[0]?.clientX;
      }}
      onTouchEnd={(event) => {
        const end = event.changedTouches[0]?.clientX;
        if (
          end !== undefined &&
          start.current !== undefined &&
          Math.abs(end - start.current) > 45
        )
          move(end < start.current ? 1 : -1);
      }}
    >
      {special ? (
        <SpecialImage show={special} id={id} />
      ) : (
        <MediaImage
          key={id}
          id={id}
          kind="preview"
          alt={`Recuerdo ${index + 1} de ${ids.length}`}
        />
      )}
      <strong>{show.name ?? 'Nuestros recuerdos'}</strong>
      <fieldset
        onKeyUp={(e) => {
          if (e.key === 'Home') setIndex(0);
          if (e.key === 'End') setIndex(ids.length - 1);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') move(-1);
          if (event.key === 'ArrowRight') move(1);
        }}
        aria-label="Reproducción"
      >
        <button type="button" aria-label="Anterior" onClick={() => move(-1)}>
          ‹
        </button>
        <button
          type="button"
          aria-label={playing ? 'Pausar' : 'Continuar'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? 'Ⅱ' : '▶'}
        </button>
        {document.fullscreenEnabled && (
          <button
            type="button"
            aria-label="Alternar pantalla completa"
            onClick={() =>
              void (document.fullscreenElement
                ? document.exitFullscreen()
                : panel.current?.requestFullscreen())
            }
          >
            ⛶
          </button>
        )}
        <progress aria-label="Posición" value={index + 1} max={ids.length} />
        <span>
          {index + 1} / {ids.length}
        </span>
        <button type="button" aria-label="Siguiente" onClick={() => move(1)}>
          ›
        </button>
      </fieldset>
    </section>
  );
}
