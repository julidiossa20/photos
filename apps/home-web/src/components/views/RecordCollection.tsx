import { Button } from '@photos/ui/Button';
import { type ContextAction, ContextMenu } from '@photos/ui/ContextMenu';
import { EmptyState } from '@photos/ui/EmptyState';
import { Icon, type IconName } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import type { ReactNode } from 'react';
import { type Item, json, type Snapshot, today } from '../../client';
import { DebtPayments } from '../../Finance';
import { type Group, labels, recordName } from '../../RecordForm';
import { text } from '../../utils/homePresentation';
import { BillSeries } from '../pages/bills/BillSeries';
import type { DialogState } from './dialogState';
import { LinkedDocument } from './LinkedDocument';
import { PendingReceiptLinks } from './PendingReceiptLinks';
import { RecipeImage } from './RecipePhoto';
import { Details } from './RecordDetails';

const financeGroups = ['accounts', 'movements', 'transfers', 'debts', 'bills'];
const historyGroups = [
  'bills',
  'movements',
  'goals',
  'contributions',
  'transfers',
  'debts',
];
// These cards already show a more useful main action, so editing lives in the menu.
const menuEditGroups = ['bills', 'debts', 'goals', 'shopping_lists'];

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
  canLinkDocuments = false,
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
  canLinkDocuments?: boolean;
}) {
  /** One visible main action per card; the rest go to the card menu. */
  function cardActions(item: Item) {
    const visible: ReactNode[] = [];
    const menu: ContextAction[] = [];
    const open = Boolean(!item.paid && !item.cancelled);
    const editable = !(
      (group === 'bills' && (item.paid || item.cancelled)) ||
      group === 'transfers' ||
      (group === 'movements' && (item.bill_id || item.debt_payment_id))
    );
    const editItem = () => edit(group, item);
    if (group === 'shopping_lists') {
      visible.push(
        <Button key="open" variant="secondary" onClick={() => setList(item.id)}>
          Abrir lista
        </Button>,
      );
      menu.push({
        label: 'Duplicar',
        icon: 'copy',
        disabled: locked,
        onSelect: () =>
          void quick(`/shopping_lists/${item.id}/copy`, json('POST', {})),
      });
    }
    if (group === 'bills' && open && item.amount)
      visible.push(
        <Button key="pay" onClick={() => setDialog({ kind: 'pay', item })}>
          Registrar pago
        </Button>,
      );
    if (group === 'bills' && open && !item.amount) {
      visible.push(
        <Button
          key="receive"
          variant="secondary"
          onClick={() => edit(group, { ...item, markReceived: true })}
        >
          Registrar recepción
        </Button>,
      );
      menu.push({
        label: 'Editar vencimiento',
        icon: 'calendar',
        onSelect: editItem,
      });
    }
    if (group === 'bills' && open && item.amount)
      menu.push({ label: 'Editar factura', icon: 'edit', onSelect: editItem });
    if (group === 'bills' && item.paid) {
      if (canLinkDocuments)
        menu.push({
          label: item.document_id ? 'Cambiar recibo' : 'Adjuntar recibo',
          icon: 'attach',
          onSelect: () => setDialog({ kind: 'receipt', item, group: 'bills' }),
        });
      menu.push({
        label: 'Corregir pago',
        icon: 'edit',
        onSelect: () => setDialog({ kind: 'reverse', item }),
      });
    }
    if (group === 'debts')
      visible.push(<DebtPayments key="debt" debt={item} changed={changed} />);
    if (group === 'movements' && canLinkDocuments)
      menu.push({
        label: item.document_id ? 'Cambiar recibo' : 'Adjuntar recibo',
        icon: 'attach',
        onSelect: () =>
          setDialog({ kind: 'receipt', item, group: 'movements' }),
      });
    if (group === 'goals') {
      visible.push(
        <Button
          key="contribution"
          variant="secondary"
          onClick={() => edit('contributions', { goal_id: item.id })}
        >
          <Icon name="plus" />
          Añadir aportación
        </Button>,
      );
      menu.push({
        label: 'Registrar retiro',
        icon: 'download',
        onSelect: () =>
          edit('contributions', { goal_id: item.id, kind: 'withdrawal' }),
      });
    }
    if (group === 'meals')
      menu.push({
        label: 'Reutilizar',
        icon: 'copy',
        onSelect: () => edit('meals', { ...item, id: undefined, day: today() }),
      });
    if (editable && group !== 'bills') {
      if (menuEditGroups.includes(group))
        menu.push({ label: 'Editar', icon: 'edit', onSelect: editItem });
      else
        visible.push(
          <Button key="edit" variant="secondary" onClick={editItem}>
            <Icon name="edit" />
            Editar
          </Button>,
        );
    }
    if (historyGroups.includes(group))
      menu.push({
        label: 'Historial',
        icon: 'clock',
        onSelect: () => setDialog({ kind: 'history', group, item }),
      });
    if (group === 'transfers' && !item.reversed)
      menu.push({
        label: 'Anular transferencia',
        icon: 'trash',
        danger: true,
        onSelect: () => setDialog({ kind: 'remove', group, item }),
      });
    if (editable && group !== 'bills')
      menu.push({
        label:
          group === 'movements'
            ? 'Anular'
            : group === 'contributions'
              ? 'Corregir registro'
              : 'Retirar',
        icon: 'trash',
        danger: true,
        onSelect: () => setDialog({ kind: 'remove', group, item }),
      });
    return { visible, menu };
  }
  return (
    <section className="home-section" key={group}>
      <div className="home-toolbar">
        <h2>{labels[group]}</h2>
        <Button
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
      {canLinkDocuments && (group === 'bills' || group === 'movements') && (
        <PendingReceiptLinks
          kind={group === 'bills' ? 'bill' : 'movement'}
          refresh={snapshot}
          changed={changed}
        />
      )}
      {records.length === 0 && (
        <EmptyState
          title="Todavía no hay registros"
          description="Los registros que guardes en esta sección aparecerán aquí."
        />
      )}
      <div
        className={[
          'home-cards',
          financeGroups.includes(group) && 'home-finance-list',
          group === 'recipes' && 'home-recipe-grid',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {records.map((item) => {
          const { visible, menu } = cardActions(item);
          const name = cardName(group, item);
          return (
            <Panel
              key={item.id}
              className={`home-card ${group === 'shopping_items' ? 'home-checklist' : ''}`}
            >
              {group === 'recipes' && (
                <RecipeImage
                  recipe={item}
                  className="home-recipe-cover"
                  placeholder
                />
              )}
              {group === 'shopping_items' ? (
                <label
                  className={`home-check ${item.bought ? 'home-bought' : ''}`}
                >
                  <input
                    type="checkbox"
                    className="home-round-check"
                    checked={Boolean(item.bought)}
                    disabled={locked}
                    onChange={(event) =>
                      void quick(
                        `/${group}/${item.id}`,
                        json('PATCH', {
                          list_id: item.list_id,
                          name: item.name,
                          quantity:
                            item.quantity === null
                              ? null
                              : String(item.quantity),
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
                <header className="home-card-head">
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
                    {name}
                  </h3>
                  {menu.length > 0 && (
                    <ContextMenu
                      label={`Más acciones de ${name}`}
                      actions={menu}
                    />
                  )}
                </header>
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
                <LinkedDocument id={item.document_id} />
              )}
              {(visible.length > 0 ||
                (group === 'shopping_items' && menu.length > 0)) && (
                <div className="home-actions home-card-actions">
                  {visible}
                  {group === 'shopping_items' && (
                    <ContextMenu
                      label={`Más acciones de ${name}`}
                      actions={menu}
                    />
                  )}
                </div>
              )}
            </Panel>
          );
        })}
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
