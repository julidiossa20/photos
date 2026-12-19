import { type ReactNode, useEffect, useId, useRef } from 'react';
import styles from './Dialog.module.css';
import { IconButton } from './IconButton';

export function Dialog({
  title,
  children,
  onClose,
  sheet = false,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  sheet?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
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
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={[styles.dialog, sheet && styles.sheet, wide && styles.wide]
        .filter(Boolean)
        .join(' ')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className={styles.heading}>
        <h2 id={titleId}>{title}</h2>
        <IconButton icon="close" label="Cerrar diálogo" onClick={onClose} />
      </header>
      {children}
    </dialog>
  );
}
