import { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api';
import { MediaImage } from './MediaImage';
import styles from './Memories.module.css';

function ApprovedThumbnail({ show, id }: { show: string; id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const request = new AbortController();
    let asset: string | undefined;
    function fetchImage() {
      void api
        .memoryImage(show, id, request.signal, 'thumbnail')
        .then((blob) => {
          if (request.signal.aborted) return;
          asset = URL.createObjectURL(blob);
          setUrl(asset);
        })
        .catch(() => {
          if (!request.signal.aborted) setUrl(undefined);
        });
    }
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              observer?.disconnect();
              fetchImage();
            }
          })
        : undefined;
    if (observer && ref.current) observer.observe(ref.current);
    else fetchImage();
    return () => {
      request.abort();
      observer?.disconnect();
      if (asset) URL.revokeObjectURL(asset);
    };
  }, [show, id]);
  return <span ref={ref}>{url && <img src={url} alt="" />}</span>;
}
export function MemoryStrip({
  ids,
  current,
  special,
  choose,
}: {
  ids: string[];
  current: number;
  special: string | undefined;
  choose: (index: number) => void;
}) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const selected = ids[current];
    const button = active.current;
    const parent = button?.parentElement;
    if (!button || !parent || !selected) return;
    const left =
      button.offsetLeft - (parent.clientWidth - button.offsetWidth) / 2;
    parent.scrollTo?.({
      left,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [current, ids]);
  return (
    <nav className={styles.strip} aria-label="Miniaturas de la presentación">
      {ids.map((id, index) => (
        <button
          type="button"
          ref={index === current ? active : null}
          key={id}
          aria-label={`Ver foto ${index + 1} de ${ids.length}`}
          aria-current={current === index ? 'true' : undefined}
          onClick={() => choose(index)}
        >
          {special ? (
            <ApprovedThumbnail show={special} id={id} />
          ) : (
            <MediaImage id={id} kind="thumbnail" alt="" lazy />
          )}
        </button>
      ))}
    </nav>
  );
}
