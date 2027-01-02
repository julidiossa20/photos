import type { Playback } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../../hooks/useSession';
import { api } from '../../../services/api';
import { useFamilyStatus } from './familyState';
import styles from './Memories.module.css';
import { MemoryStrip } from './MemoryStrip';
import { SlideImage } from './SlideImage';

/** Reuses the previous playback, and its `ids` array, when only `expires` changed. */
export function samePlayback(previous: Playback, next: Playback): Playback {
  const stable = (value: Playback) =>
    JSON.stringify({ ...value, expires: undefined });
  if (stable(previous) === stable(next)) return previous;
  return JSON.stringify(previous.ids) === JSON.stringify(next.ids)
    ? { ...next, ids: previous.ids }
    : next;
}

/** Next photo that has not failed; automatic playback skips broken ones. */
function nextPlayable(ids: string[], skipped: Set<string>, previous: number) {
  for (let step = 1; step <= ids.length; step++) {
    const candidate = (previous + step) % ids.length;
    const value = ids[candidate];
    if (value && !skipped.has(value)) return candidate;
  }
  return previous;
}

export function Memories({ preview }: { preview?: Playback }) {
  const { session } = useSession();
  const status = useFamilyStatus();
  const account =
    status?.represented?.id ??
    (session.state === 'authenticated' ? session.user.id : 'preview');
  return <MemoryPlayer key={account} account={account} preview={preview} />;
}
export function MemoryPlayer({
  preview,
  account,
}: {
  preview: Playback | undefined;
  account: string;
}) {
  const storageKey = `photos-memory-strip:${account}`;
  const [strip, setStrip] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'true';
    } catch {
      return false;
    }
  });
  const [quiet, setQuiet] = useState(false);
  const [full, setFull] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const manual = useRef(false);
  const idle = useRef<number | undefined>(undefined);
  function reveal() {
    setQuiet(false);
    clearTimeout(idle.current);
    if (document.fullscreenElement === panel.current || expanded)
      idle.current = window.setTimeout(() => setQuiet(true), 3400);
  }
  useEffect(() => {
    function sync() {
      setFull(
        document.fullscreenElement === panel.current && Boolean(panel.current),
      );
      setQuiet(false);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setExpanded(false);
        setQuiet(false);
      }
    }
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', handleEscape);
    return () => {
      clearTimeout(idle.current);
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const [show, setShow] = useState<Playback>(preview ?? { ids: [] });
  const { ids, special, seconds = 6 } = show;

  const idsRef = useRef<string[]>([]);
  const [unavailable, setUnavailable] = useState<Set<string>>(() => new Set());
  const exhausted =
    ids.length > 0 && ids.every((value) => unavailable.has(value));
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
  );

  useEffect(() => {
    if (!manual.current)
      setPlaying(
        show.autoplay !== false &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      );
  }, [show.autoplay]);
  const start = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (preview) {
      setUnavailable(new Set());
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
        setExpanded(false);
        setShow({ ids: [] });
        return;
      }

      void api
        .memories(active.signal)
        .then((result) => {
          if (active.signal.aborted) return;
          if (JSON.stringify(idsRef.current) !== JSON.stringify(result.ids)) {
            setUnavailable(new Set());
            idsRef.current = result.ids;
          }
          // `expires` changes on every poll; keeping the previous object when
          // nothing else changed avoids restarting autoplay and the images.
          setShow((previous) => samePlayback(previous, result));
          setIndex((previous) => previous % Math.max(1, result.ids.length));
          timer = window.setTimeout(
            refresh,
            result.expires !== undefined && result.expires <= 15000
              ? result.expires + 250
              : 15000,
          );
        })
        .catch((error: unknown) => {
          if (active.signal.aborted) return;
          // A passing network failure keeps the current photos on screen.
          const status = (error as { status?: number } | null)?.status;
          if (status === 401 || status === 403) setShow({ ids: [] });
          timer = window.setTimeout(refresh, 30000);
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
  const skipped = useRef(unavailable);
  useEffect(() => {
    skipped.current = unavailable;
  }, [unavailable]);
  useEffect(() => {
    if (exhausted || !playing || ids.length < 2) return;
    // Automatic playback skips photos that already failed; manual navigation
    // can still reach them and retry.
    const timer = setInterval(
      () =>
        setIndex((previous) => nextPlayable(ids, skipped.current, previous)),
      seconds * 1000,
    );
    return () => clearInterval(timer);
  }, [playing, ids, seconds, exhausted]);

  // An unrecoverable photo is skipped shortly instead of waiting a full turn.
  const current = ids[index];
  const currentFailed = current !== undefined && unavailable.has(current);
  useEffect(() => {
    if (!currentFailed || exhausted || !playing || ids.length < 2) return;
    const timer = setTimeout(
      () =>
        setIndex((previous) => nextPlayable(ids, skipped.current, previous)),
      1200,
    );
    return () => clearTimeout(timer);
  }, [currentFailed, exhausted, playing, ids]);

  useEffect(() => {
    if (!full && !expanded) return;
    idle.current = window.setTimeout(() => setQuiet(true), 3400);
    return () => clearTimeout(idle.current);
  }, [full, expanded]);
  const id = ids[index] ?? ids[0];
  const next = ids
    .map((_, step) => ids[(index + step + 1) % ids.length])
    .find((value) => value !== undefined && !unavailable.has(value));
  if (!id) return null;
  if (exhausted)
    return (
      <div role="status">
        No hay recuerdos disponibles en este momento.{' '}
        <button type="button" onClick={() => setUnavailable(new Set())}>
          Volver a intentar
        </button>
      </div>
    );
  const scopeKey = JSON.stringify([special, ids]);
  function move(delta: number) {
    setIndex((previous) => (previous + delta + ids.length) % ids.length);
  }
  return (
    <section
      ref={panel}
      data-strip={strip}
      data-expanded={expanded}
      data-quiet={(full || expanded) && quiet}
      onPointerMove={reveal}
      onPointerDown={reveal}
      onFocus={reveal}
      onKeyDownCapture={reveal}
      className={styles.banner}
      data-transition={show.transition}
      aria-label="Nuestros recuerdos"
      onTouchStart={(event) => {
        if (event.target instanceof Element && event.target.closest('nav')) {
          start.current = undefined;
          return;
        }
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
      <SlideImage
        key={special ?? 'library'}
        special={special}
        id={id}
        next={next}
        playing={playing}
        onResult={(candidate, ok) =>
          setUnavailable((previous) => {
            if (previous.has(candidate) !== ok) return previous;
            const changed = new Set(previous);
            if (ok) changed.delete(candidate);
            else changed.add(candidate);
            return changed;
          })
        }
      />
      <header>
        <small>Nuestros recuerdos</small>
        <strong>{show.name ?? 'Un día para recordar'}</strong>
        {id && show.captures?.[id] && <time>{show.captures[id]}</time>}
      </header>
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
          onClick={() => {
            manual.current = true;
            setPlaying(!playing);
          }}
        >
          {playing ? 'Ⅱ' : '▶'}
        </button>
        <button
          type="button"
          className={styles.toggle}
          aria-label={strip ? 'Ocultar miniaturas' : 'Mostrar miniaturas'}
          title={strip ? 'Ocultar miniaturas' : 'Mostrar miniaturas'}
          aria-pressed={strip}
          onClick={() => {
            setStrip(!strip);
            try {
              localStorage.setItem(storageKey, String(!strip));
            } catch {
              return;
            }
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="3" y="4" width="18" height="11" rx="2" />
            <path d="M3 19h5m2 0h4m2 0h5" />
          </svg>
        </button>
        {!document.fullscreenEnabled && (
          <button
            type="button"
            aria-label="Alternar pantalla completa"
            onClick={() => setExpanded(!expanded)}
          >
            ⛶
          </button>
        )}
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
      {strip && (
        <MemoryStrip
          key={scopeKey}
          ids={ids}
          current={index}
          special={special}
          choose={setIndex}
        />
      )}
    </section>
  );
}
