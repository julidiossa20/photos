import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Feedback } from '../../core/Feedback';

export function DestinationAudience({
  folders,
  albums,
}: {
  folders: string[];
  albums: string[];
}) {
  const [preview, setPreview] = useState<{
    key: string;
    viewers: number;
    organizers: number;
  }>();
  const [error, setError] = useState('');
  const key = JSON.stringify([folders, albums]);
  useEffect(() => {
    const active = new AbortController();
    const [folders, albums] = JSON.parse(key) as [string[], string[]];
    setError('');
    if (folders.length || albums.length)
      void api.destinationAudience(folders, albums, active.signal).then(
        (result) => {
          if (!active.signal.aborted) setPreview({ key, ...result });
        },
        (failure) => {
          if (!active.signal.aborted) setError(errorMessage(failure));
        },
      );
    return () => active.abort();
  }, [key]);
  if (!folders.length && !albums.length)
    return <p>Sin destinos que den acceso en Mi perfil.</p>;
  if (error) return <Feedback error>{error}</Feedback>;
  if (preview?.key !== key)
    return <Feedback>Calculando los permisos de los destinos…</Feedback>;
  return (
    <p>
      Los permisos de estos destinos permiten consultar a {preview.viewers}{' '}
      personas en Mi perfil. {preview.organizers} de ellas pueden organizar.
    </p>
  );
}
