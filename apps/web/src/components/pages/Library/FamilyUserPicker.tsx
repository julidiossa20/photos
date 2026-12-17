import { useId } from 'react';

type Account = { id: string; name: string; email: string };

export function matchesFamilyUser(account: Account, search: string) {
  return `${account.name} ${account.email}`
    .toLocaleLowerCase()
    .includes(search.trim().toLocaleLowerCase());
}

export function FamilyUserPicker({
  accounts,
  search,
  onSearch,
  selected,
  onSelect,
  className,
}: {
  accounts: Account[];
  search: string;
  onSearch: (value: string) => void;
  selected: string;
  onSelect: (id: string) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label>
        Buscar por nombre o correo
        <input
          type="search"
          value={search}
          maxLength={120}
          onChange={(event) => onSearch(event.currentTarget.value)}
        />
      </label>
      <div>
        <label htmlFor={id}>Usuario</label>
        <select
          id={id}
          value={selected}
          onChange={(event) => onSelect(event.currentTarget.value)}
        >
          <option value="">Selecciona un usuario</option>
          {accounts.map(({ id, name, email }) => (
            <option value={id} key={id}>
              {name} · {email}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
