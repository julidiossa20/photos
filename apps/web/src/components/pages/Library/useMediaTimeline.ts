import type { MediaTimeline } from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import type { GalleryDensity } from './MediaGrid';

export function useMediaTimeline(enabled: boolean) {
  const [summary, setSummary] = useState<MediaTimeline>();
  const [error, setError] = useState('');
  const pending = useRef<AbortController>(null);
  const load = useCallback(() => {
    if (!enabled) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    void api.mediaTimeline(request.signal).then(
      (value) => {
        if (request.signal.aborted) return;
        setSummary(value);
        setError('');
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
  }, [enabled]);
  useEffect(() => {
    load();
    return () => pending.current?.abort();
  }, [load]);
  return {
    summary,
    error,
    reload: () => {
      setError('');
      load();
    },
  };
}

export function useVisiblePeriod(enabled: boolean, content: unknown) {
  const [visible, setVisible] = useState<string>();
  useEffect(() => {
    if (!enabled || !content) return;
    const headings = [
      ...document.querySelectorAll<HTMLElement>('main h2[data-period]'),
    ];
    let frame = 0;
    function measure() {
      frame = 0;
      const current =
        headings.findLast(
          (heading) => heading.getBoundingClientRect().top <= 148,
        ) ?? headings[0];
      setVisible(current?.dataset.period);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, [enabled, content]);
  return visible;
}

export function useGalleryDensity() {
  const [density, setDensity] = useState<GalleryDensity>(() => {
    try {
      const stored = localStorage.getItem('photos-gallery-density');
      if (stored === 'compact' || stored === 'spacious') return stored;
    } catch {}
    return 'normal';
  });
  return [
    density,
    (next: GalleryDensity) => {
      setDensity(next);
      try {
        localStorage.setItem('photos-gallery-density', next);
      } catch {}
    },
  ] as const;
}
