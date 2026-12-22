import { Panel } from '@photos/ui/Panel';
import { useContext } from 'react';
import { cents, type Snapshot } from '../../../client';
import {
  Amount,
  FinancialPrivacy,
  PrivateComparison,
} from '../../../FinancialPrivacy';
export function FlowComparison({ snapshot }: { snapshot: Snapshot }) {
  const hidden = useContext(FinancialPrivacy);
  if (hidden)
    return (
      <Panel>
        <h2>Comparación del periodo</h2>
        <PrivateComparison />
      </Panel>
    );
  const month = snapshot.summary.at(-1)?.month;
  return snapshot.summary
    .filter((row) => row.month === month)
    .map(({ income, expenses, currency }) => {
      const received = cents(income);
      const spent = cents(expenses);
      let max = received;
      if (spent > max) max = spent;
      return (
        <Panel className="home-comparison" key={currency}>
          <h2>Ingresos y gastos del mes · {currency}</h2>
          <label>
            Ingresos · <Amount value={received} currency={currency} />
            <progress
              max={100}
              value={max ? Number((received * 100n) / max) : 0}
            />
          </label>
          <label>
            Gastos · <Amount value={spent} currency={currency} />
            <progress
              max={100}
              value={max ? Number((spent * 100n) / max) : 0}
            />
          </label>
          <strong>
            Saldo <Amount value={received - spent} currency={currency} />
          </strong>
        </Panel>
      );
    });
}
