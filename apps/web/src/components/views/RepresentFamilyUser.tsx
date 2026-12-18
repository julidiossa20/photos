import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Dialog } from '../core/Dialog';
import { Feedback } from '../core/Feedback';
import { FamilyUserPicker } from '../pages/Library/FamilyUserPicker';
import styles from './LibraryLayout.module.css';

export function RepresentFamilyUser({
  onSelect,
  onClose,
  busy,
  error,
}: {
  onSelect: (id: string) => void;
  onClose: () => void;
  busy: boolean;
  error: string;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [result, setResult] = useState<{
    search: string;
    accounts?: Awaited<ReturnType<typeof api.familyModeAccounts>>;
    error?: string;
  }>();
  const current = result?.search === search ? result : undefined;
  const account = current?.accounts?.find(({ id }) => id === selected);
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(
      () => {
        void api.familyModeAccounts(search, request.signal).then(
          (accounts) => {
            if (!request.signal.aborted) setResult({ search, accounts });
          },
          (failure) => {
            if (!request.signal.aborted)
              setResult({ search, error: errorMessage(failure) });
          },
        );
      },
      search ? 180 : 0,
    );
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [search]);
  return (
    <Dialog
      title="Acceder como otra persona"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>
        Los cambios que hagas se aplicarán a la cuenta seleccionada y quedarán
        registrados a tu nombre.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected && !busy) onSelect(selected);
        }}
      >
        <fieldset className={styles.representationFields} disabled={busy}>
          <FamilyUserPicker
            className={styles.representationPicker}
            accounts={current?.accounts ?? []}
            search={search}
            onSearch={(value) => {
              setSelected('');
              setSearch(value);
            }}
            selected={selected}
            onSelect={setSelected}
          />
          {account && (
            <p className={styles.selectedAccount}>
              <strong>{account.name}</strong> · {account.email}
            </p>
          )}
          {!current && <Feedback>Buscando cuentas…</Feedback>}
          {current?.accounts?.length === 0 && (
            <Feedback>No hay cuentas activas que coincidan.</Feedback>
          )}
          {(error || current?.error) && (
            <Feedback error>{error || current?.error}</Feedback>
          )}
          <Button type="submit" disabled={!selected || busy}>
            {busy ? 'Cambiando…' : 'Acceder'}
          </Button>
        </fieldset>
      </form>
    </Dialog>
  );
}
