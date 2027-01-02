import { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api';
import { Button } from '../../core/Button';

type StreamLink = { url: string; expiresAt: number };

const maxRenewals = 3;
const renewMarginMs = 5000;

/**
 * Plays the video derivative through a short-lived signed link, so the media
 * element streams with Range requests without the session header or cookie.
 * An expired link is renewed on error or stall and playback resumes in place.
 */
export function NativeVideo({
  id,
  title,
  link,
  className,
}: {
  id: string;
  title: string;
  /** Issues the signed link; defaults to the library video of id. */
  link?: (signal: AbortSignal) => Promise<StreamLink>;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const issue = useRef(link);
  issue.current = link;
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the player
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const request = new AbortController();
    const { signal } = request;
    let expiresAt = 0;
    let renewals = 0;
    let pending = false;
    setStatus('loading');

    const release = () => {
      element.pause();
      element.removeAttribute('src');
      element.load();
    };
    const open = async (resume?: { time: number; play: boolean }) => {
      pending = true;
      try {
        const next = await (issue.current?.(signal) ??
          api.streamLink(id, 'video', signal));
        if (signal.aborted) return;
        expiresAt = next.expiresAt;
        if (resume)
          element.addEventListener(
            'loadedmetadata',
            () => {
              element.currentTime = resume.time;
              if (resume.play) element.play().catch(() => undefined);
            },
            { once: true, signal },
          );
        element.src = next.url;
        setStatus('ready');
      } catch {
        if (signal.aborted) return;
        release();
        setStatus('failed');
      } finally {
        pending = false;
      }
    };
    const renew = () => {
      if (pending || signal.aborted || !element.getAttribute('src')) return;
      if (renewals >= maxRenewals) {
        release();
        setStatus('failed');
        return;
      }
      renewals += 1;
      void open({ time: element.currentTime, play: !element.paused });
    };

    element.addEventListener('error', renew, { signal });
    element.addEventListener(
      'stalled',
      () => {
        if (Date.now() >= expiresAt - renewMarginMs) renew();
      },
      { signal },
    );
    element.addEventListener(
      'loadeddata',
      () => {
        renewals = 0;
      },
      { signal },
    );
    void open();
    return () => {
      request.abort();
      release();
    };
  }, [id, attempt]);

  return (
    <>
      {status === 'loading' && <span role="status">Cargando vídeo…</span>}
      {status === 'failed' && (
        <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>
          Reintentar vídeo
        </Button>
      )}
      {/* biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track. */}
      <video
        ref={video}
        className={className}
        hidden={status !== 'ready'}
        controls
        playsInline
        preload="metadata"
        controlsList="nodownload"
        aria-label={title}
      />
    </>
  );
}
