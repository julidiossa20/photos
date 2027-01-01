import { homeCurrencies } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Panel } from '@photos/ui/Panel';
import { SelectField } from '@photos/ui/SelectField';
import { json, type Snapshot } from '../../../client';

export function Settings({
  snapshot,
  locked,
  quick,
}: {
  snapshot: Snapshot;
  locked: boolean;
  quick: (path: `/${string}`, options: RequestInit) => Promise<void>;
}) {
  return (
    <Panel>
      <h2>Moneda predeterminada</h2>
      <p>
        Se propone al registrar nuevas operaciones. Cada registro conserva su
        moneda.
      </p>
      <form
        className="home-actions home-settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          void quick(
            '/settings',
            json('PATCH', {
              currency: new FormData(event.currentTarget).get('currency'),
            }),
          );
        }}
      >
        <SelectField
          label="Moneda"
          name="currency"
          defaultValue={snapshot.currency}
        >
          {homeCurrencies.map((code) => (
            <option key={code}>{code}</option>
          ))}
        </SelectField>
        <Button disabled={locked}>Guardar</Button>
      </form>
    </Panel>
  );
}
