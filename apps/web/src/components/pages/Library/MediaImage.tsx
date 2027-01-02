import type { MediaDerivative } from '@photos/shared';
import { useEffect, useState } from 'react';
import { android, api } from '../../../services/api';

// A derivative can still be processing or being regenerated after a recovery,
// so a failed load is retried a few times instead of latching forever.
const retryDelays = [2_000, 6_000, 15_000, 30_000];

type Variant = MediaDerivative | 'original';

type Attempt = {
  source: string;
  round: number;
  /** Position in the list of variants tried during the current round. */
  stage: number;
  state: 'loading' | 'waiting' | 'failed';
};

function initialAttempt(source: string): Attempt {
  return { source, round: 0, stage: 0, state: 'loading' };
}

/** Preview falls back to the thumbnail and, when authorized, the original. */
export function imageVariants(
  kind: MediaDerivative,
  original: boolean,
): Variant[] {
  const variants: Variant[] =
    kind === 'preview' ? ['preview', 'thumbnail'] : [kind];
  return original ? [...variants, 'original'] : variants;
}

function failedAttempt(
  previous: Attempt,
  source: string,
  variants: Variant[],
): Attempt {
  const current =
    previous.source === source ? previous : initialAttempt(source);
  if (current.state !== 'loading') return current;
  if (current.stage + 1 < variants.length)
    return { ...current, stage: current.stage + 1 };
  return {
    ...current,
    state: current.round < retryDelays.length ? 'waiting' : 'failed',
  };
}

export function MediaImage({
  id,
  kind,
  alt,
  lazy = false,
  original = false,
}: {
  id: string;
  kind: MediaDerivative;
  alt: string;
  lazy?: boolean;
  /** Lets administrators see the original when no derivative is available. */
  original?: boolean;
}) {
  // Android fetches derivatives as blobs and cannot request the original.
  const variants = imageVariants(kind, original && !android);
  const source = `${id}:${kind}:${variants.length}`;
  const [stored, setAttempt] = useState(() => initialAttempt(source));
  const { round, stage, state } =
    stored.source === source ? stored : initialAttempt(source);
  const variant = variants[Math.min(stage, variants.length - 1)] ?? kind;
  const key = `${source}:${round}:${variant}`;
  const [androidAsset, setAndroidAsset] = useState<{
    key: string;
    url: string;
  }>();

  useEffect(() => {
    if (state !== 'waiting') return;
    const timer = window.setTimeout(
      () =>
        setAttempt((previous) =>
          previous.source === source && previous.state === 'waiting'
            ? {
                ...previous,
                round: previous.round + 1,
                stage: 0,
                state: 'loading',
              }
            : previous,
        ),
      retryDelays[round] ?? 30_000,
    );
    return () => window.clearTimeout(timer);
  }, [source, state, round]);

  useEffect(() => {
    if (!android || state !== 'loading' || variant === 'original') return;
    const request = new AbortController();
    let url: string | undefined;
    void api
      .getDerivative(id, variant, request.signal)
      .then((blob) => {
        if (request.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setAndroidAsset({ key, url });
      })
      .catch(() => {
        if (!request.signal.aborted)
          setAttempt((previous) =>
            failedAttempt(previous, source, imageVariants(kind, false)),
          );
      });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, kind, source, variant, key, state]);

  if (state === 'failed') return <span>Vista previa no disponible</span>;
  if (state === 'waiting') return <span>Preparando vista previa…</span>;
  const url = android
    ? androidAsset?.key === key
      ? androidAsset.url
      : undefined
    : api.mediaUrl(id, variant);
  if (!url) return <span>Cargando…</span>;
  return (
    <img
      key={key}
      src={url}
      alt={alt}
      loading={lazy ? 'lazy' : 'eager'}
      decoding="async"
      onError={() =>
        setAttempt((previous) => failedAttempt(previous, source, variants))
      }
    />
  );
}
