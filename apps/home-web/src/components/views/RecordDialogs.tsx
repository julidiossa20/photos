import type { ApplicationId } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { api, type Item, json, message, type Snapshot } from '../../client';
import { TransferForm } from '../../Finance';
import { type Group, RecordForm } from '../../RecordForm';
import { CopyMeals } from '../pages/meals/CopyMeals';
import { MealShopping } from '../pages/meals/MealShopping';
import { ActionForm } from './ActionForm';
import type { DialogState } from './dialogState';
import { ReceiptCapture } from './ReceiptCapture';
import { History } from './RecordHistory';
import { LinkField } from './ReferenceField';
import { formTitles } from './recordFields';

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
  const receiptErrors = useFormErrors();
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
                ? formTitles[dialog.group][dialog.item?.id ? 1 : 0]
                : dialog.kind === 'history'
                  ? 'Historial'
                  : dialog.kind === 'receipt'
                    ? dialog.group === 'movements'
                      ? 'Recibo del movimiento'
                      : 'Recibo de la factura'
                    : dialog.kind === 'reverse'
                      ? 'Corregir pago'
                      : dialog.kind === 'pay'
                        ? 'Registrar pago'
                        : dialog.kind === 'copy'
                          ? 'Copiar menú'
                          : 'Lista de compras desde el menú'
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
            ) : dialog.kind === 'receipt' ? (
              <form
                className="home-fields"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const choice = String(
                    new FormData(form).get('document_id') ?? '',
                  );
                  if (!choice) {
                    setDialog(undefined);
                    return;
                  }
                  if (locked) return;
                  setLocked(true);
                  setError('');
                  receiptErrors.clear();
                  void api
                    .home(
                      `/${dialog.group ?? 'bills'}/${dialog.item.id}/document`,
                      json('PUT', {
                        document_id: choice === 'clear' ? null : choice,
                      }),
                    )
                    .then(
                      () => {
                        changed();
                        const unchanged =
                          dialog.group === 'movements'
                            ? 'El importe no cambia.'
                            : 'El pago no cambia.';
                        setNotice(
                          choice === 'clear'
                            ? `Recibo desvinculado. ${unchanged}`
                            : `Recibo adjuntado. ${unchanged}`,
                        );
                      },
                      (failure) =>
                        setError(
                          receiptErrors.show(form, failure) ?? message(failure),
                        ),
                    )
                    .finally(() => setLocked(false));
                }}
              >
                <p>
                  Vincula el recibo guardado en Documents.{' '}
                  {dialog.group === 'movements'
                    ? 'El importe y la fecha del movimiento no cambian.'
                    : 'El importe, las fechas y el pago de la factura no cambian.'}
                </p>
                <LinkField
                  spec={{
                    key: 'document_id',
                    label: 'Recibo',
                    type: 'reference',
                    reference: 'documents',
                    optional: true,
                  }}
                  current={dialog.item.document_id}
                />
                <ReceiptCapture
                  target={{
                    kind: dialog.group === 'movements' ? 'movement' : 'bill',
                    id: dialog.item.id,
                  }}
                  onLinked={() => {
                    changed();
                    setNotice('Recibo guardado en Documents y vinculado.');
                  }}
                />
                {error && <Feedback error>{error}</Feedback>}
                <div className="home-form-save">
                  <Button
                    type="button"
                    variant="subtle"
                    onClick={() => setDialog(undefined)}
                  >
                    Cancelar
                  </Button>
                  <Button disabled={locked}>Guardar recibo</Button>
                </div>
              </form>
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
            ) : dialog.kind === 'copy' ? (
              <CopyMeals
                view={dialog.view}
                anchor={dialog.anchor}
                onCancel={() => setDialog(undefined)}
                onDone={(text) => {
                  changed();
                  setNotice(text);
                }}
              />
            ) : dialog.kind === 'generate' ? (
              <MealShopping
                lists={data.shopping_lists ?? []}
                list={dialog.list}
                view={dialog.view}
                anchor={dialog.anchor}
                onCancel={() => setDialog(undefined)}
                onDone={(text) => {
                  changed();
                  setNotice(text);
                }}
              />
            ) : (
              <ActionForm
                state={dialog}
                submit={(values) =>
                  action(
                    `/bills/${dialog.item.id}/pay`,
                    json('POST', {
                      ...values,
                      account_id: values.account_id || null,
                      movement_id: values.movement_id || null,
                    }),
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
