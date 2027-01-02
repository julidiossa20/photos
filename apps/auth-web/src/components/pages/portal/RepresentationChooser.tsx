import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';

export function RepresentationChooser({
  people,
  person,
  setPerson,
  close,
  represent,
}: {
  people: { id: string; name: string }[];
  person: string;
  setPerson: (id: string) => void;
  close: () => void;
  represent: (id: string) => void;
}) {
  return (
    <Dialog title="Acceder como otra persona" onClose={close}>
      <form
        className="auth-fields"
        onSubmit={(event) => {
          event.preventDefault();
          if (person) represent(person);
        }}
      >
        <label>
          Cuenta familiar{' '}
          <select
            value={person}
            onChange={(event) => setPerson(event.currentTarget.value)}
            required
          >
            <option value="">Selecciona una cuenta</option>
            {people.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={!person}>Acceder</Button>
      </form>
    </Dialog>
  );
}
