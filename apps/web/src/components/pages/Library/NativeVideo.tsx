import { useEffect, useState } from 'react';
import { api } from '../../../services/api';
import { Button } from '../../core/Button';

/**
 * Android cannot send the session cookie with <video src>, so the playable
 * derivative is fetched with the Bearer token and played from memory.
 */
export function NativeVideo({ id, title }: { id: string; title: string }) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the request
  useEffect(() => {
    const request = new AbortController();
    let created: string | undefined;
    setFailed(false);
    api.getDerivative(id, 'video', request.signal).then(
      (blob) => {
        if (request.signal.aborted) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      () => {
        if (!request.signal.aborted) setFailed(true);
      },
    );
    return () => {
      request.abort();
      if (created) URL.revokeObjectURL(created);
      setUrl(undefined);
    };
  }, [id, attempt]);

  if (failed)
    return (
      <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>
        Reintentar vídeo
      </Button>
    );
  if (!url) return <span role="status">Cargando vídeo…</span>;
  return (
    // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
    <video
      src={url}
      controls
      playsInline
      controlsList="nodownload"
      aria-label={title}
    />
  );
}
