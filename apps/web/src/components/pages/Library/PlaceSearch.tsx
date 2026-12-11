import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import type { MapCamera } from './MapCanvas';
import atlas from './naturalEarth.json';
import styles from './PlacesPage.module.css';

type Town = [
  name: string,
  alias: string,
  region: string,
  longitude: number,
  latitude: number,
  zoom: number,
];
type Result = MapCamera & { name: string };
const normalized = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
const towns = (atlas.places as Town[]).map(
  ([name, alias, region, longitude, latitude, zoom]) => ({
    country: normalized(region),
    search: normalized(`${name} ${alias} ${region}`),
    exact: [normalized(name), normalized(alias)],
    camera: {
      longitude,
      latitude,
      zoom,
      name: region ? `${name} · ${region}` : name,
    },
  }),
);

export function PlaceSearch({
  addresses,
  onPick,
  compact = false,
}: {
  addresses: boolean;
  onPick(result: Result): void;
  compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Result[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = normalized(query);
    if (term.length < 2) return;
    setError('');
    request.current?.abort();
    const local = towns
      .filter(({ search }) => search.includes(term))
      .sort(
        (a, b) =>
          Number(b.exact.includes(term)) - Number(a.exact.includes(term)) ||
          Number(a.country === term) - Number(b.country === term),
      )
      .slice(0, 8)
      .map(({ camera }) => camera);
    setMatches(local);
    if (!addresses || local.length) return;
    const active = new AbortController();
    request.current = active;
    setBusy(true);
    try {
      const found = await api.searchMapAddress(query.trim(), active.signal);
      if (!active.signal.aborted)
        setMatches(
          found.map(({ latitude, longitude, label }) => ({
            latitude,
            longitude,
            zoom: label.street ? 16 : label.municipality ? 12 : 8,
            name:
              [
                ...new Set(
                  [
                    label.name,
                    label.street,
                    label.municipality,
                    label.country,
                  ].filter(Boolean),
                ),
              ].join(' · ') || 'Lugar encontrado',
          })),
        );
    } catch (failure) {
      if (!active.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className={styles.searchBox}>
      <form className={styles.toolbar} onSubmit={(event) => void search(event)}>
        <input
          type="search"
          aria-label="Buscar un lugar"
          maxLength={120}
          minLength={2}
          placeholder={addresses ? 'Ciudad, país o dirección' : 'Ciudad o país'}
          value={query}
          onChange={(event) => {
            request.current?.abort();
            setQuery(event.currentTarget.value);
            setMatches(undefined);
            setBusy(false);
            setError('');
          }}
        />
        <Button type="submit" disabled={busy || query.trim().length < 2}>
          {compact ? 'Buscar' : 'Buscar lugar'}
        </Button>
      </form>
      {busy && <Feedback>Buscando lugares…</Feedback>}
      {error && <Feedback error>{error}</Feedback>}
      {!busy && !error && matches?.length === 0 && (
        <Feedback>No encontramos ese lugar.</Feedback>
      )}
      {!!matches?.length && (
        <ul className={styles.searchMatches} aria-label="Lugares encontrados">
          {matches.map((result) => (
            <li key={`${result.longitude}:${result.latitude}:${result.name}`}>
              <Button
                variant="subtle"
                onClick={() => {
                  onPick(result);
                  setMatches(undefined);
                  setQuery(result.name);
                }}
              >
                {result.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
