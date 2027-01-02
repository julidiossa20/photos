import { Button } from '@photos/ui/Button';
import { SearchField } from '@photos/ui/SearchField';
import type { SetURLSearchParams } from 'react-router-dom';

export function DebtsSearch({
  params,
  query,
  setParams,
}: {
  params: URLSearchParams;
  query: string;
  setParams: SetURLSearchParams;
}) {
  return (
    <form
      className="home-actions"
      onSubmit={(event) => {
        event.preventDefault();
        const search = String(
          new FormData(event.currentTarget).get('search') ?? '',
        ).trim();
        const next = new URLSearchParams(params);
        if (search) next.set('q', search);
        else next.delete('q');
        setParams(next);
      }}
    >
      <SearchField
        key={query}
        name="search"
        label="Buscar deudas"
        defaultValue={query}
        maxLength={120}
      />
      <Button variant="secondary">Buscar</Button>
    </form>
  );
}
