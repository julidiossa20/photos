import {
  isMonthDay,
  type PresentationMatch,
  presentationPhotoLimit,
} from '@photos/shared';
import { ActionBar } from '@photos/ui/ActionBar';
import { Card } from '@photos/ui/Card';
import { ChoiceCard, ChoiceGroup } from '@photos/ui/ChoiceCard';
import { FormField, FormGrid } from '@photos/ui/FormField';
import type { IconName } from '@photos/ui/Icon';
import { SelectableGrid, SelectableTile } from '@photos/ui/SelectableTile';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { MediaImage } from './MediaImage';
import styles from './PresentationWizard.module.css';
import {
  buildSearch,
  monthNames,
  type SearchDraft,
  type SearchKind,
} from './presentationDraft';
import { TagPicker } from './TagPicker';

const pageSize = 48;

export const searchKinds: {
  kind: SearchKind;
  icon: IconName;
  title: string;
  description: string;
}[] = [
  {
    kind: 'range',
    icon: 'calendar',
    title: 'Entre dos fechas',
    description: 'Fotos tomadas en un periodo exacto.',
  },
  {
    kind: 'recurring',
    icon: 'clock',
    title: 'Las mismas fechas cada año',
    description: 'Por ejemplo, del 15 de diciembre al 10 de enero.',
  },
  {
    kind: 'month',
    icon: 'grid',
    title: 'Un mes de todos los años',
    description: 'Todas las fotos de ese mes, sin importar el año.',
  },
  {
    kind: 'day',
    icon: 'calendar',
    title: 'Un día de todos los años',
    description: 'Cumpleaños, aniversarios y fechas señaladas.',
  },
  {
    kind: 'folder',
    icon: 'folder',
    title: 'Una carpeta',
    description: 'Fotos guardadas en una carpeta y sus subcarpetas.',
  },
  {
    kind: 'album',
    icon: 'albums',
    title: 'Un álbum',
    description: 'Fotos que ya reuniste en un álbum.',
  },
  {
    kind: 'tags',
    icon: 'tag',
    title: 'Etiquetas',
    description: 'Fotos con cualquiera de las etiquetas elegidas.',
  },
  {
    kind: 'favorites',
    icon: 'favorite',
    title: 'Favoritas',
    description: 'Las fotos que marcaste como favoritas.',
  },
  {
    kind: 'manual',
    icon: 'search',
    title: 'Elegir una a una',
    description: 'Busca por nombre o texto y marca las que quieras.',
  },
];

/** Day and month selectors stored as MM-DD; February 29 is allowed. */
export function MonthDayField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  const [month = 1, day = 1] = value.split('-').map(Number);
  const set = (nextMonth: number, nextDay: number) => {
    let clamped = nextDay;
    const pad = (number: number) => String(number).padStart(2, '0');
    while (clamped > 28 && !isMonthDay(`${pad(nextMonth)}-${pad(clamped)}`))
      clamped -= 1;
    onChange(`${pad(nextMonth)}-${pad(clamped)}`);
  };
  return (
    <fieldset className={styles.monthDay}>
      <legend>{label}</legend>
      <select
        aria-label={`${label}: día`}
        value={day}
        onChange={(event) => set(month, Number(event.target.value))}
      >
        {Array.from({ length: 31 }, (_, index) => (
          <option key={index + 1} value={index + 1}>
            {index + 1}
          </option>
        ))}
      </select>
      <select
        aria-label={`${label}: mes`}
        value={month}
        onChange={(event) => set(Number(event.target.value), day)}
      >
        {monthNames.map((name, index) => (
          <option key={name} value={index + 1}>
            {name}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

function CollectionField({
  kind,
  value,
  onChange,
}: {
  kind: 'folder' | 'album';
  value: SearchDraft['collection'];
  onChange(value: SearchDraft['collection']): void;
}) {
  const [filter, setFilter] = useState('');
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      void api.listOrganization({ kind, q: filter }, request.signal).then(
        (result) => {
          if (!request.signal.aborted) setItems(result.items);
        },
        (failure) => {
          if (!request.signal.aborted) setError(errorMessage(failure));
        },
      );
    }, 200);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [kind, filter]);
  const noun = kind === 'folder' ? 'carpeta' : 'álbum';
  const options =
    value && !items.some((item) => item.id === value.id)
      ? [value, ...items]
      : items;
  return (
    <>
      <FormField label={`Buscar ${noun}`}>
        {(control) => (
          <input
            {...control}
            type="search"
            maxLength={120}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        )}
      </FormField>
      <FormField label={kind === 'folder' ? 'Carpeta' : 'Álbum'}>
        {(control) => (
          <select
            {...control}
            value={value?.id ?? ''}
            onChange={(event) =>
              onChange(
                options.find((item) => item.id === event.target.value) ?? null,
              )
            }
          >
            <option value="">Elige {noun}</option>
            {options.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        )}
      </FormField>
      {error && <Feedback error>{error}</Feedback>}
    </>
  );
}

function CriterionFields({
  draft,
  change,
}: {
  draft: SearchDraft;
  change(patch: Partial<SearchDraft>): void;
}) {
  switch (draft.kind) {
    case 'range':
      return (
        <FormGrid>
          <FormField label="Desde">
            {(control) => (
              <input
                {...control}
                type="date"
                value={draft.from}
                onChange={(event) => change({ from: event.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="Hasta"
            error={
              draft.from && draft.to && draft.from > draft.to
                ? 'La fecha final debe ser igual o posterior a la inicial.'
                : undefined
            }
          >
            {(control) => (
              <input
                {...control}
                type="date"
                value={draft.to}
                onChange={(event) => change({ to: event.target.value })}
              />
            )}
          </FormField>
        </FormGrid>
      );
    case 'recurring':
      return (
        <>
          <FormGrid>
            <MonthDayField
              label="Desde"
              value={draft.recurringFrom}
              onChange={(recurringFrom) => change({ recurringFrom })}
            />
            <MonthDayField
              label="Hasta"
              value={draft.recurringTo}
              onChange={(recurringTo) => change({ recurringTo })}
            />
          </FormGrid>
          {draft.recurringFrom > draft.recurringTo && (
            <p className={styles.note}>
              El periodo cruza el fin de año: incluye desde el día inicial hasta
              el 31 de diciembre y desde el 1 de enero hasta el día final.
            </p>
          )}
        </>
      );
    case 'month':
      return (
        <FormField label="Mes">
          {(control) => (
            <select
              {...control}
              value={draft.month}
              onChange={(event) =>
                change({ month: Number(event.target.value) })
              }
            >
              {monthNames.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </FormField>
      );
    case 'day':
      return (
        <MonthDayField
          label="Día"
          value={draft.day}
          onChange={(day) => change({ day })}
        />
      );
    case 'folder':
    case 'album':
      return (
        <FormGrid>
          <CollectionField
            key={draft.kind}
            kind={draft.kind}
            value={draft.collection}
            onChange={(collection) => change({ collection })}
          />
        </FormGrid>
      );
    case 'tags':
      return (
        <TagPicker
          selected={draft.tags}
          onChange={(tags) => change({ tags: tags.slice(0, 20) })}
        />
      );
    case 'favorites':
      return (
        <p className={styles.note}>
          Se muestran tus fotos favoritas disponibles en la biblioteca.
        </p>
      );
    case 'manual':
      return (
        <FormField
          label="Buscar en la biblioteca"
          hint="Deja el campo vacío para ver todas las fotos."
        >
          {(control) => (
            <input
              {...control}
              type="search"
              maxLength={120}
              value={draft.q}
              onChange={(event) => change({ q: event.target.value })}
            />
          )}
        </FormField>
      );
  }
}

/** Shows the date of a match in a compact, readable way. */
export function matchCaption(match: PresentationMatch | undefined) {
  if (!match) return undefined;
  if (!match.taken) return match.name || 'Sin fecha';
  const date = new Date(`${match.taken}T00:00:00Z`);
  return Number.isNaN(date.valueOf())
    ? match.taken
    : new Intl.DateTimeFormat('es', {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(date);
}

export function SearchStep({
  draft,
  onDraft,
  order,
  onOrder,
  seed,
  selected,
  onSelected,
  known,
  onKnown,
}: {
  draft: SearchDraft;
  onDraft(draft: SearchDraft): void;
  order: 'recent' | 'oldest' | 'random';
  onOrder(order: 'recent' | 'oldest' | 'random'): void;
  seed: string;
  selected: string[];
  onSelected(ids: string[]): void;
  known: Map<string, PresentationMatch>;
  onKnown(matches: PresentationMatch[]): void;
}) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{
    items: PresentationMatch[];
    total: number;
  }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const search = buildSearch(draft);
  const searchKey = search ? JSON.stringify(search) : '';
  const delay = draft.kind === 'manual' ? 300 : 0;
  useEffect(() => {
    if (!searchKey) {
      setPage(undefined);
      return;
    }
    const request = new AbortController();
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      void api
        .presentationMatches(
          {
            search: JSON.parse(searchKey),
            order,
            seed,
            offset,
            limit: pageSize,
          },
          request.signal,
        )
        .then(
          (result) => {
            if (request.signal.aborted) return;
            setPage(result);
            onKnown(result.items);
          },
          (failure) => {
            if (!request.signal.aborted) setError(errorMessage(failure));
          },
        )
        .finally(() => {
          if (!request.signal.aborted) setLoading(false);
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [searchKey, order, seed, offset, delay, onKnown]);
  function change(patch: Partial<SearchDraft>) {
    setOffset(0);
    setNotice('');
    onDraft({ ...draft, ...patch });
  }
  function toggle(id: string, checked: boolean) {
    if (!checked) onSelected(selected.filter((value) => value !== id));
    else if (selected.length < presentationPhotoLimit)
      onSelected([...selected, id]);
    else
      setNotice(
        `Una presentación admite hasta ${presentationPhotoLimit} fotos.`,
      );
  }
  async function selectAll() {
    if (!search) return;
    setError('');
    setNotice('');
    try {
      const result = await api.allPresentationMatches({ search, order, seed });
      const chosen = new Set(selected);
      const added = result.ids.filter((id) => !chosen.has(id));
      const room = presentationPhotoLimit - selected.length;
      onSelected([...selected, ...added.slice(0, room)]);
      if (result.truncated || added.length > room)
        setNotice(
          `Se añadieron ${Math.min(added.length, room)} fotos. Una presentación admite hasta ${presentationPhotoLimit}.`,
        );
      else
        setNotice(
          added.length
            ? `Se añadieron ${added.length} fotos a la selección.`
            : 'Todas las coincidencias ya estaban seleccionadas.',
        );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }
  const chosen = new Set(selected);
  const onPage = page?.items.filter((item) => chosen.has(item.id)).length ?? 0;
  return (
    <>
      <ChoiceGroup legend="¿Cómo quieres buscar las fotos?">
        {searchKinds.map((option) => (
          <ChoiceCard
            key={option.kind}
            name="presentation-search"
            value={option.kind}
            icon={option.icon}
            title={option.title}
            description={option.description}
            checked={draft.kind === option.kind}
            onChange={() => change({ kind: option.kind })}
          />
        ))}
      </ChoiceGroup>
      <Card
        title={searchKinds.find((option) => option.kind === draft.kind)?.title}
        description="Fechas para buscar fotos: solo deciden qué fotos aparecen en los resultados. Cuándo se reproduce se elige en el paso 3."
        level={3}
      >
        <CriterionFields draft={draft} change={change} />
      </Card>
      <Card
        title="Resultados"
        level={3}
        actions={
          <FormField label="Orden">
            {(control) => (
              <select
                {...control}
                value={order}
                onChange={(event) => {
                  setOffset(0);
                  onOrder(event.target.value as typeof order);
                }}
              >
                <option value="recent">Más recientes primero</option>
                <option value="oldest">Más antiguas primero</option>
                <option value="random">Aleatorio</option>
              </select>
            )}
          </FormField>
        }
      >
        <p className={styles.counter} role="status">
          {!search
            ? 'Completa el criterio para ver fotos.'
            : loading && !page
              ? 'Buscando fotos…'
              : `${page?.total ?? 0} coincidencias · ${selected.length} seleccionadas`}
        </p>
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        {page && page.total > 0 && (
          <div className={styles.toolbar}>
            <Button type="button" onClick={() => void selectAll()}>
              Seleccionar todas las coincidencias
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={onPage === page.items.length}
              onClick={() => {
                const add = page.items
                  .map((item) => item.id)
                  .filter((id) => !chosen.has(id))
                  .slice(0, presentationPhotoLimit - selected.length);
                onSelected([...selected, ...add]);
              }}
            >
              Seleccionar esta página
            </Button>
            <Button
              type="button"
              variant="subtle"
              disabled={!selected.length}
              onClick={() => {
                setNotice('');
                onSelected([]);
              }}
            >
              Vaciar selección
            </Button>
          </div>
        )}
        {page && page.items.length > 0 ? (
          <SelectableGrid label="Fotos encontradas">
            {page.items.map((item) => (
              <SelectableTile
                key={item.id}
                label={`Seleccionar ${item.name || 'foto'}${item.taken ? `, ${item.taken}` : ''}`}
                caption={matchCaption(known.get(item.id) ?? item)}
                checked={chosen.has(item.id)}
                onChange={(event) => toggle(item.id, event.target.checked)}
              >
                <MediaImage id={item.id} kind="thumbnail" alt="" lazy />
              </SelectableTile>
            ))}
          </SelectableGrid>
        ) : (
          search &&
          page &&
          !loading && (
            <p className={styles.note}>
              No hay fotos que coincidan. Prueba con otro criterio.
            </p>
          )
        )}
        {page && page.total > pageSize && (
          <ActionBar
            start={
              <span className={styles.counter}>
                Página {Math.floor(offset / pageSize) + 1} de{' '}
                {Math.ceil(page.total / pageSize)}
              </span>
            }
          >
            <Button
              type="button"
              variant="secondary"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - pageSize))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={offset + pageSize >= page.total}
              onClick={() => setOffset(offset + pageSize)}
            >
              Siguiente
            </Button>
          </ActionBar>
        )}
      </Card>
    </>
  );
}
