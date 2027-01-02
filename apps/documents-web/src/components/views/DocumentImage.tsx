import { isNative } from '@photos/native';
import { useBlobUrl } from '@photos/native/panels';
import type { ComponentProps } from 'react';
import { api } from '../../api';

type Asset = `pages/${number}`;

/** Protected document page; Android reads it with the Bearer session. */
export function DocumentImage({
  id,
  asset,
  alt,
  ...image
}: Omit<ComponentProps<'img'>, 'src' | 'alt'> & {
  id: string;
  asset: Asset;
  alt: string;
}) {
  const native = isNative();
  const blob = useBlobUrl(native ? `${id}:${asset}` : undefined, (signal) =>
    api.documentBlob(id, asset, signal),
  );
  if (!native)
    return <img {...image} alt={alt} src={api.documentUrl(id, asset)} />;
  if (blob.failed) return <span>Vista previa no disponible</span>;
  if (!blob.url) return <span role="status">Cargando…</span>;
  return <img {...image} alt={alt} src={blob.url} />;
}
