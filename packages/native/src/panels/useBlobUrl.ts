import { useEffect, useState } from 'react';

/**
 * Object URL for a protected file read with the Bearer session. Android
 * cannot attach the session to <img>, so the bytes are fetched and shown from
 * memory. `key` undefined skips the request (for example, outside Android).
 */
export function useBlobUrl(
  key: string | undefined,
  load: (signal: AbortSignal) => Promise<Blob>,
) {
  const [state, setState] = useState<{
    key: string;
    url?: string;
    failed?: boolean;
  }>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: The key identifies the file that `load` reads.
  useEffect(() => {
    if (!key) return;
    const request = new AbortController();
    let created: string | undefined;
    load(request.signal).then(
      (blob) => {
        if (request.signal.aborted) return;
        created = URL.createObjectURL(blob);
        setState({ key, url: created });
      },
      () => {
        if (!request.signal.aborted) setState({ key, failed: true });
      },
    );
    return () => {
      request.abort();
      if (created) URL.revokeObjectURL(created);
    };
  }, [key]);

  if (!key || state?.key !== key) return { loading: !!key };
  return { url: state.url, failed: !!state.failed, loading: false };
}
