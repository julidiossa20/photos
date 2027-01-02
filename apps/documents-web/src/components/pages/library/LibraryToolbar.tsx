import {
  dateCriterionLabels,
  type DocumentDateCriterion,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import type { FormEvent } from 'react';
import type { Density, Layout, Level } from './preferences';

const levels: [Level, string][] = [
  ['years', 'Años'],
  ['months', 'Meses'],
  ['documents', 'Documentos'],
];
const densities: [Density, string][] = [
  ['comfortable', 'Tarjetas grandes'],
  ['normal', 'Tarjetas normales'],
  ['compact', 'Tarjetas pequeñas'],
];
export type SearchScope = 'folder' | 'subfolders' | 'library';

/** Search inside the open folder, its subfolders or the whole library. */
export function FolderSearch({
  folderName,
  query,
  scope,
  search,
}: {
  folderName: string;
  query: string;
  scope: SearchScope;
  search: (query: string, scope: SearchScope) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    search(
      String(data.get('q') ?? '').trim(),
      (data.get('scope') as SearchScope | null) ?? 'folder',
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: role remains available in WebViews without the search element.
    <form className="documents-folder-search" role="search" onSubmit={submit}>
      <label>
        <span className="visually-hidden">Buscar en {folderName}</span>
        <input
          name="q"
          type="search"
          maxLength={120}
          defaultValue={query}
          placeholder={`Buscar en ${folderName}`}
        />
      </label>
      <label>
        <span className="visually-hidden">Alcance de la búsqueda</span>
        <select name="scope" defaultValue={scope}>
          <option value="folder">Esta carpeta</option>
          <option value="subfolders">Incluir subcarpetas</option>
          <option value="library">Toda la biblioteca</option>
        </select>
      </label>
      <IconButton icon="search" label="Buscar" type="submit" />
    </form>
  );
}

export function LibraryToolbar({
  title,
  chronologyAvailable,
  chronological,
  level,
  setLevel,
  criterion,
  setCriterion,
  order,
  setOrder,
  orderLocked,
  layout,
  setLayout,
  density,
  setDensity,
  filtersOpen,
  toggleFilters,
  activeFilters,
  selecting,
  toggleSelecting,
  canSelect,
}: {
  title: string;
  chronologyAvailable: boolean;
  chronological: boolean;
  level: Level;
  setLevel: (level: Level) => void;
  criterion: DocumentDateCriterion;
  setCriterion: (criterion: DocumentDateCriterion) => void;
  order: string;
  setOrder: (order: string) => void;
  orderLocked: boolean;
  layout: Layout;
  setLayout: (layout: Layout) => void;
  density: Density;
  setDensity: (density: Density) => void;
  filtersOpen: boolean;
  toggleFilters: () => void;
  activeFilters: number;
  selecting: boolean;
  toggleSelecting: () => void;
  canSelect: boolean;
}) {
  return (
    <div className="documents-toolbar">
      <h2>{title}</h2>
      <div className="documents-toolbar-controls">
        {chronological && (
          <fieldset className="documents-segment">
            <legend className="visually-hidden">Nivel de la cronología</legend>
            {levels.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={level === key}
                onClick={() => setLevel(key)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        )}
        {chronological && (
          <label>
            <span>Agrupar por</span>
            <select
              value={criterion}
              onChange={(event) =>
                setCriterion(event.currentTarget.value as DocumentDateCriterion)
              }
            >
              {Object.entries(dateCriterionLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!orderLocked && (
          <label>
            <span>Orden</span>
            <select
              value={order}
              onChange={(event) => setOrder(event.currentTarget.value)}
            >
              {chronologyAvailable && <option value="date">Cronológico</option>}
              <option value="recent">Fecha de carga</option>
              <option value="name">Nombre</option>
              <option value="size">Tamaño</option>
              <option value="type">Tipo</option>
            </select>
          </label>
        )}
        <Button
          variant="secondary"
          aria-expanded={filtersOpen}
          onClick={toggleFilters}
        >
          <Icon name="settings" /> Filtros
          {activeFilters > 0 && (
            <span className="documents-count">{activeFilters}</span>
          )}
        </Button>
        <fieldset className="documents-presentation">
          <legend className="visually-hidden">Presentación</legend>
          <IconButton
            icon="grid"
            label="Cuadrícula"
            aria-pressed={layout === 'grid'}
            onClick={() => setLayout('grid')}
          />
          <IconButton
            icon="list"
            label="Lista"
            aria-pressed={layout === 'list'}
            onClick={() => setLayout('list')}
          />
          {layout === 'grid' && (
            <ContextMenu
              label="Tamaño de las tarjetas"
              actions={densities.map(([key, label]) => ({
                label,
                icon: density === key ? 'check' : undefined,
                onSelect: () => setDensity(key),
              }))}
            />
          )}
        </fieldset>
        {canSelect && (
          <Button
            variant={selecting ? undefined : 'secondary'}
            aria-pressed={selecting}
            onClick={toggleSelecting}
          >
            <Icon name="check" />{' '}
            {selecting ? 'Terminar selección' : 'Seleccionar'}
          </Button>
        )}
      </div>
    </div>
  );
}
