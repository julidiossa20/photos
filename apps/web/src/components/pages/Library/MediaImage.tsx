import type { MediaDerivative } from '@photos/shared';
import { useEffect, useState } from 'react';
import { android, api } from '../../../services/api';

export function MediaImage({
  id,
  kind,
  alt,
  lazy = false,
}: {
  id: string;
  kind: MediaDerivative;
  alt: string;
  lazy?: boolean;
}) {
  const [androidAsset, setAndroidAsset] = useState<{
    id: string;
    kind: MediaDerivative;
    url: string;
  }>();
  const [failedUrl, setFailedUrl] = useState('');
  useEffect(() => {
    if (!android) return;
    const request = new AbortController();
    let url: string | undefined;
    void api
      .getDerivative(id, kind, request.signal)
      .then((blob) => {
        if (request.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setAndroidAsset({ id, kind, url });
      })
      .catch(() => undefined);
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, kind]);

  const url = android
    ? androidAsset?.id === id && androidAsset.kind === kind
      ? androidAsset.url
      : undefined
    : api.mediaUrl(id, kind);
  if (!url || url === failedUrl) return <span>Vista previa no disponible</span>;
  return (
    <img
      src={url}
      alt={alt}
      loading={lazy ? 'lazy' : 'eager'}
      decoding="async"
      onError={() => setFailedUrl(url)}
    />
  );
}
