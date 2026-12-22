import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import type { SetURLSearchParams } from 'react-router-dom';

export function DocumentFilters({
  params,
  setParams,
}: {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
}) {
  return (
    <details className="documents-filters">
      <summary>
        <Icon name="settings" />
        Filtros
      </summary>
      <form
        className="documents-actions"
        onSubmit={(event) => {
          event.preventDefault();
          const next = new URLSearchParams(params);
          for (const [key, value] of new FormData(event.currentTarget)) {
            if (value) next.set(key, String(value));
            else next.delete(key);
          }
          next.delete('offset');
          setParams(next);
        }}
      >
        <label>
          Formato{' '}
          <select name="format" defaultValue={params.get('format') ?? ''}>
            <option value="">Todos</option>
            <option value="application/pdf">PDF</option>
            <option value="image/jpeg">JPEG</option>
            <option value="image/png">PNG</option>
            <option value="application/vnd.openxmlformats-officedocument.wordprocessingml.document">
              Word
            </option>
            <option value="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
              Excel
            </option>
            <option value="application/vnd.openxmlformats-officedocument.presentationml.presentation">
              PowerPoint
            </option>
            <option value="text/plain">TXT</option>
            <option value="text/csv">CSV</option>
          </select>
        </label>
        <label>
          Etiqueta{' '}
          <input
            name="tag"
            defaultValue={params.get('tag') ?? ''}
            maxLength={80}
          />
        </label>
        <label>
          Fecha documental desde{' '}
          <input
            name="dateFrom"
            type="date"
            defaultValue={params.get('dateFrom') ?? ''}
          />
        </label>
        <label>
          Fecha de carga desde{' '}
          <input
            name="addedFrom"
            type="date"
            defaultValue={params.get('addedFrom') ?? ''}
          />
        </label>
        <Button variant="secondary">Aplicar filtros</Button>
      </form>
    </details>
  );
}
