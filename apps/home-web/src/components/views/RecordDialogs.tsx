import type { ApplicationId } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { api, type Item, json, message, type Snapshot } from '../../client';
import { TransferForm } from '../../Finance';
import { type Group, RecordForm } from '../../RecordForm';
import { ActionForm } from './ActionForm';
import type { DialogState } from './dialogState';
import { History } from './RecordHistory';

export function RecordDialogs({
  dialog,
  cardName,
  data,
  snapshot,
  period,
  applications,
  country,
  selectedCurrency,
  action,
  changed,
  locked,
  error,
  setDialog,
  setLocked,
  setError,
  setNotice,
}: {
  dialog?: DialogState;
  cardName: (group: Group, item: Item) => string;
  data: Snapshot['data'];
  snapshot: Snapshot;
  period: string;
  applications: ApplicationId[];
  country?: Item['country'];
  selectedCurrency?: Snapshot['currency'];
  action: (path: `/${string}`, options: RequestInit) => Promise<void>;
  changed: () => void;
  locked: boolean;
  error: string;
  setDialog: (value: undefined) => void;
  setLocked: (value: boolean) => void;
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  return (
    <>
      {dialog?.kind === 'remove' ? (
        <ConfirmDialog
          title={
            dialog.group === 'movements'
              ? 'Anular movimiento'
              : dialog.group === 'transfers'
                ? 'Anular transferencia'
                : 'Confirmar retirada'
          }
          message={`Se retirará «${cardName(dialog.group, dialog.item)}» de esta vista.`}
          confirmLabel={
            dialog.group === 'movements' || dialog.group === 'transfers'
              ? 'Confirmar anulación'
              : 'Retirar registro'
          }
          danger
          onClose={() => setDialog(undefined)}
          onConfirm={() =>
            action(`/${dialog.group}/${dialog.item.id}`, {
              method: 'DELETE',
            })
          }
        />
      ) : (
        dialog && (
          <Dialog
            title={
              dialog.kind === 'edit'
                ? dialog.group === 'transfers'
                  ? 'Transferir entre cuentas'
                  : dialog.item?.id
                    ? 'Editar registro'
                    : dialog.group === 'recipes'
                      ? 'Nueva receta'
                      : 'Nuevo registro'
                : dialog.kind === 'history'
                  ? 'Historial'
                  : dialog.kind === 'reverse'
                    ? 'Corregir pago'
                    : dialog.kind === 'pay'
                      ? 'Registrar pago'
                      : dialog.kind === 'copy'
                        ? 'Copiar planificación'
                        : 'Generar compras'
            }
            onClose={() => setDialog(undefined)}
            confirmUnsaved={dialog.kind === 'edit' || dialog.kind === 'pay'}
            wide
          >
            {dialog.kind === 'edit' && dialog.group === 'transfers' ? (
              <TransferForm done={changed} />
            ) : dialog.kind === 'edit' ? (
              <RecordForm
                group={dialog.group}
                item={
                  country && !dialog.item?.id
                    ? { country, ...dialog.item }
                    : dialog.item
                }
                currency={selectedCurrency ?? snapshot.currency}
                data={data}
                period={period}
                applications={applications}
                onCancel={() => setDialog(undefined)}
                commit={(change) =>
                  action(
                    dialog.item?.id
                      ? `/${dialog.group}/${dialog.item.id}`
                      : `/${dialog.group}`,
                    json(dialog.item?.id ? 'PATCH' : 'POST', change),
                  )
                }
              />
            ) : dialog.kind === 'history' ? (
              <History group={dialog.group} id={dialog.item.id} />
            ) : dialog.kind === 'reverse' ? (
              <form
                className="home-fields"
                onSubmit={(event) => {
                  event.preventDefault();
                  const keepNext = true;
                  if (locked) return;
                  setLocked(true);
                  setError('');
                  void api
                    .home<{ next: string }>(
                      `/bills/${dialog.item.id}/reverse`,
                      json('POST', { keepNext }),
                    )
                    .then(
                      (result) => {
                        changed();
                        setNotice(
                          dialog.item.external_payment
                            ? 'Pago desvinculado. Se conservó el movimiento.'
                            : result.next === 'kept'
                              ? 'Pago corregido y siguiente factura conservada.'
                              : 'Pago corregido. El gasto se anuló.',
                        );
                      },
                      (failure) => setError(message(failure)),
                    )
                    .finally(() => setLocked(false));
                }}
              >
                <p>
                  {dialog.item.external_payment
                    ? 'Se desvinculará el gasto existente y se conservará en la cuenta.'
                    : 'Se anulará el gasto creado con el pago.'}{' '}
                  La factura volverá a estar pendiente y se conservarán los
                  siguientes vencimientos.
                </p>

                {error && <Feedback error>{error}</Feedback>}
                <Button disabled={locked} variant="danger">
                  Confirmar corrección
                </Button>
              </form>
            ) : (
              <ActionForm
                state={dialog}
                submit={(values) =>
                  action(
                    dialog.kind === 'pay'
                      ? `/bills/${dialog.item.id}/pay`
                      : dialog.kind === 'copy'
                        ? '/meals/copy'
                        : `/shopping_lists/${dialog.list.id}/from-meals`,
                    json(
                      'POST',
                      dialog.kind === 'pay'
                        ? {
                            ...values,
                            account_id: values.account_id || null,
                            movement_id: values.movement_id || null,
                          }
                        : values,
                    ),
                  )
                }
              />
            )}
          </Dialog>
        )
      )}
    </>
  );
}
