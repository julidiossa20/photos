import { Button } from '@photos/ui/Button';
import { EmptyState } from '@photos/ui/EmptyState';
import { Icon, type IconName } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import { type Item, json, type Snapshot, today } from '../../client';
import { DebtPayments } from '../../Finance';
import { type Group, labels, recordName } from '../../RecordForm';
import { text } from '../../utils/homePresentation';
import { BillSeries } from '../pages/bills/BillSeries';
import type { DialogState } from './dialogState';
import { Details } from './RecordDetails';
export function RecordCollection({
  group,
  records,
  selectedList,
  setList,
  period,
  snapshot,
  locked,
  edit,
  more,
  quick,
  setDialog,
  changed,
  cardName,
}: {
  group: Group;
  records: Item[];
  selectedList?: Item;
  setList: (id: string) => void;
  period: string;
  snapshot: Snapshot;
  locked: boolean;
  edit: (group: Group, item?: Partial<Item>) => void;
  more: (group: Group) => Promise<void>;
  quick: (path: `/${string}`, options: RequestInit) => Promise<void>;
  setDialog: (dialog: DialogState) => void;
  changed: () => void;
  cardName: (group: Group, item: Item) => string;
}) {
  return (
    <section className="home-section" key={group}>
      <div className="home-toolbar">
        <h2>{labels[group]}</h2>
        <Button
          variant="secondary"
          disabled={group === 'shopping_items' && !selectedList}
          onClick={() =>
            edit(
              group,
              group === 'shopping_items'
                ? { list_id: selectedList?.id }
                : group === 'budgets'
                  ? { month: period }
                  : undefined,
            )
          }
        >
          <Icon name="plus" />
          {group === 'transfers' ? 'Transferir entre cuentas' : 'Añadir'}
        </Button>
      </div>
      {group === 'shopping_items' && selectedList && (
        <div className="home-actions">
          <strong>{recordName(selectedList)}</strong>
          <Button
            variant="secondary"
            onClick={() => setDialog({ kind: 'generate', list: selectedList })}
          >
            Generar desde menús
          </Button>
        </div>
      )}
      {records.length === 0 && (
        <EmptyState
          title="Todavía no hay registros"
          description="Los registros que guardes en esta sección aparecerán aquí."
        />
      )}
      <div
        className={`home-cards ${['accounts', 'movements', 'transfers', 'debts', 'bills'].includes(group) ? 'home-finance-list' : ''}`}
      >
        {records.map((item) => (
          <Panel
            key={item.id}
            className={`home-card ${group === 'shopping_items' ? 'home-checklist' : ''}`}
          >
            {group === 'shopping_items' ? (
              <label
                className={`home-check ${item.bought ? 'home-bought' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(item.bought)}
                  disabled={locked}
                  onChange={(event) =>
                    void quick(
                      `/${group}/${item.id}`,
                      json('PATCH', {
                        list_id: item.list_id,
                        name: item.name,
                        quantity:
                          item.quantity === null ? null : String(item.quantity),
                        unit: item.unit,
                        category: item.category,
                        bought: event.currentTarget.checked,
                      }),
                    )
                  }
                />{' '}
                {recordName(item)}{' '}
                {item.quantity === null
                  ? ''
                  : String(item.quantity ?? '').replace('.', ',')}{' '}
                {text(item.unit)}
              </label>
            ) : (
              <h3>
                {group === 'accounts' && <Icon name="folder" />}
                {group === 'movements' && (
                  <Icon name={item.kind === 'income' ? 'plus' : 'tag'} />
                )}
                {group === 'goals' && (
                  <Icon
                    name={
                      (['favorite', 'calendar', 'folder', 'tag'].includes(
                        text(item.icon),
                      )
                        ? item.icon
                        : 'favorite') as IconName
                    }
                  />
                )}{' '}
                {cardName(group, item)}
              </h3>
            )}
            {group === 'shopping_items' && item.category != null && (
              <p className="home-muted">{text(item.category)}</p>
            )}
            <Details group={group} item={item} snapshot={snapshot} />
            {group === 'bills' && (
              <BillSeries
                item={item}
                categories={snapshot.data.categories}
                period={period}
                changed={changed}
                edit={(value) => edit(group, value)}
              />
            )}
            {typeof item.document_id === 'string' && (
              <a href={`/documents/view/${item.document_id}`}>
                Abrir documento
              </a>
            )}
            <div className="home-actions">
              {group === 'shopping_lists' && (
                <>
                  <Button variant="secondary" onClick={() => setList(item.id)}>
                    Abrir lista
                  </Button>
                  <Button
                    variant="subtle"
                    disabled={locked}
                    onClick={() =>
                      void quick(
                        `/shopping_lists/${item.id}/copy`,
                        json('POST', {}),
                      )
                    }
                  >
                    Duplicar
                  </Button>
                </>
              )}
              {group === 'bills' &&
                !item.paid &&
                !item.cancelled &&
                !!item.amount && (
                  <Button onClick={() => setDialog({ kind: 'pay', item })}>
                    Registrar pago
                  </Button>
                )}
              {group === 'bills' &&
                !item.paid &&
                !item.cancelled &&
                !item.amount && (
                  <Button variant="subtle" onClick={() => edit(group, item)}>
                    Modificar vencimiento
                  </Button>
                )}
              {group === 'bills' && !!item.paid && (
                <Button
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'reverse', item })}
                >
                  Corregir pago
                </Button>
              )}
              {group === 'debts' && (
                <DebtPayments debt={item} changed={changed} />
              )}
              {[
                'bills',
                'movements',
                'goals',
                'contributions',
                'transfers',
                'debts',
              ].includes(group) && (
                <Button
                  variant="subtle"
                  onClick={() => setDialog({ kind: 'history', group, item })}
                >
                  Historial
                </Button>
              )}
              {group === 'meals' && (
                <Button
                  variant="subtle"
                  onClick={() =>
                    edit('meals', {
                      ...item,
                      id: undefined,
                      day: today(),
                    })
                  }
                >
                  Reutilizar
                </Button>
              )}
              {group === 'goals' && (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => edit('contributions', { goal_id: item.id })}
                  >
                    Añadir aportación
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      edit('contributions', {
                        goal_id: item.id,
                        kind: 'withdrawal',
                      })
                    }
                  >
                    Registrar retiro
                  </Button>
                </>
              )}
              {group === 'transfers' && !item.reversed && (
                <Button
                  variant="subtle"
                  onClick={() => setDialog({ kind: 'remove', group, item })}
                >
                  Anular transferencia
                </Button>
              )}
              {!(
                (group === 'bills' && (item.paid || item.cancelled)) ||
                group === 'transfers' ||
                (group === 'movements' &&
                  (item.bill_id || item.debt_payment_id))
              ) && (
                <>
                  <Button
                    variant="subtle"
                    onClick={() =>
                      edit(
                        group,
                        group === 'bills' && !item.amount
                          ? { ...item, markReceived: true }
                          : item,
                      )
                    }
                  >
                    {group === 'bills'
                      ? item.amount
                        ? 'Editar factura'
                        : 'Registrar recepción'
                      : 'Editar'}
                  </Button>
                  {group !== 'bills' && (
                    <Button
                      variant="subtle"
                      onClick={() => setDialog({ kind: 'remove', group, item })}
                    >
                      {group === 'movements'
                        ? 'Anular'
                        : group === 'contributions'
                          ? 'Corregir registro'
                          : 'Retirar'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </Panel>
        ))}
      </div>
      {snapshot.nextOffsets[group] !== undefined && (
        <Button
          variant="secondary"
          disabled={locked}
          onClick={() => void more(group)}
        >
          Cargar más {labels[group].toLowerCase()}
        </Button>
      )}
    </section>
  );
}
