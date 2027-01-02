import { type ReactNode, useCallback, useEffect, useId, useRef } from 'react';
import styles from './Dialog.module.css';
import { IconButton } from './IconButton';

export function Dialog({
  title,
  children,
  onClose,
  sheet = false,
  wide = false,
  side = false,
  confirmUnsaved = false,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  sheet?: boolean;
  wide?: boolean;
  /** Side panel anchored to the end edge; full screen on phones. */
  side?: boolean;
  confirmUnsaved?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const titleId = useId();
  useEffect(() => {
    const element = ref.current;
    const trigger = document.activeElement;
    if (element && !element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.open = true;
    }
    return () => {
      if (element?.open && typeof element.close === 'function') element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  const hasChanges = useCallback(
    () =>
      dirty.current || Boolean(ref.current?.querySelector('[data-unsaved]')),
    [],
  );
  useEffect(() => {
    if (!confirmUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (hasChanges()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [confirmUnsaved, hasChanges]);
  function close() {
    if (
      confirmUnsaved &&
      hasChanges() &&
      !window.confirm('Hay cambios sin guardar. ¿Quieres cerrar el formulario?')
    )
      return;
    onClose();
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={[
        styles.dialog,
        sheet && styles.sheet,
        wide && styles.wide,
        side && styles.side,
      ]
        .filter(Boolean)
        .join(' ')}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onChangeCapture={
        confirmUnsaved
          ? (event) => {
              if (
                event.target instanceof HTMLElement &&
                !event.target.matches('[data-preview-input]')
              )
                dirty.current = true;
            }
          : undefined
      }
    >
      <header className={styles.heading}>
        <h2 id={titleId}>{title}</h2>
        <IconButton icon="close" label="Cerrar diálogo" onClick={close} />
      </header>
      {children}
    </dialog>
  );
}
