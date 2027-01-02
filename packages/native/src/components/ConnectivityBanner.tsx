import { signInUrl } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { modulePaths } from '../modules';
import { type ApiStatus, apiStatusEvent } from '../nativeApi';
import { on } from '../plugins/core';
import { type NetworkStatus, PhotosDevice } from '../plugins/photosDevice';
import { PhotosTransfer, type TransferItem } from '../plugins/photosTransfer';
import styles from './native.module.css';

export type Connectivity =
  | 'online'
  | 'offline'
  | 'wifi'
  | 'server'
  | 'expired'
  | 'incompatible'
  | 'pending';

/** Most relevant state first: nothing works offline or without a session. */
export function connectivityState({
  network,
  api,
  pending,
  waitingNetwork,
}: {
  network?: Pick<NetworkStatus, 'connected' | 'type'>;
  api: ApiStatus;
  pending: number;
  waitingNetwork: boolean;
}): Connectivity {
  if (network && !network.connected) return 'offline';
  if (api === 'session-expired') return 'expired';
  if (api === 'incompatible') return 'incompatible';
  if (api === 'unavailable') return 'server';
  if (pending > 0 && waitingNetwork && network?.type !== 'wifi') return 'wifi';
  if (pending > 0) return 'pending';
  return 'online';
}

function plural(count: number) {
  return count === 1 ? '1 archivo' : `${count} archivos`;
}

export function ConnectivityBanner({
  onRetry = () => window.location.reload(),
}: {
  /** Retries the failed server work; reloads the page by default. */
  onRetry?: () => void;
}) {
  const [network, setNetwork] = useState<NetworkStatus>();
  const [api, setApi] = useState<ApiStatus>('ok');
  const [transfers, setTransfers] = useState<{
    pending: number;
    waitingNetwork: boolean;
  }>({ pending: 0, waitingNetwork: false });

  const readTransfers = useCallback(() => {
    void PhotosTransfer.list().then(
      ({ items, totals }) =>
        setTransfers({
          pending: totals.pending,
          waitingNetwork: items.some(
            (item: TransferItem) => item.status === 'waiting_network',
          ),
        }),
      () => undefined,
    );
  }, []);

  useEffect(() => {
    void PhotosDevice.getNetwork().then(setNetwork, () => undefined);
    readTransfers();
    const stopNetwork = on<NetworkStatus>(
      PhotosDevice,
      'networkChange',
      setNetwork,
    );
    const stopTransfers = on(PhotosTransfer, 'transferChanged', readTransfers);
    const status = (event: Event) =>
      setApi((event as CustomEvent<ApiStatus>).detail);
    window.addEventListener(apiStatusEvent, status);
    return () => {
      stopNetwork();
      stopTransfers();
      window.removeEventListener(apiStatusEvent, status);
    };
  }, [readTransfers]);

  const state = connectivityState({ network, api, ...transfers });
  if (state === 'online') return null;
  const { pathname, search, hash } = window.location;
  const content: Record<
    Exclude<Connectivity, 'online'>,
    { tone: 'warning' | 'danger' | 'info'; text: string; action: ReactNode }
  > = {
    offline: {
      tone: 'warning',
      text: 'Sin conexión. Los envíos pendientes continuarán al volver la red.',
      action: (
        <Button
          variant="secondary"
          onClick={() =>
            void PhotosDevice.getNetwork().then(setNetwork, () => undefined)
          }
        >
          Reintentar
        </Button>
      ),
    },
    wifi: {
      tone: 'info',
      text: `Esperando Wi-Fi para enviar ${plural(transfers.pending)}.`,
      action: (
        <a href={`${modulePaths.settings}#almacenamiento`}>Cambiar ajustes</a>
      ),
    },
    server: {
      tone: 'danger',
      text: 'El servidor no está disponible en este momento.',
      action: (
        <Button
          variant="secondary"
          onClick={() => {
            setApi('ok');
            onRetry();
          }}
        >
          Reintentar
        </Button>
      ),
    },
    expired: {
      tone: 'danger',
      text: 'Tu sesión ha caducado.',
      action: <a href={signInUrl(pathname + search + hash)}>Iniciar sesión</a>,
    },
    incompatible: {
      tone: 'danger',
      text: 'Esta versión de la aplicación ya no es compatible con el servidor. Actualízala para continuar.',
      action: <a href={`${modulePaths.settings}#aplicacion`}>Actualizar</a>,
    },
    pending: {
      tone: 'info',
      text: `Sincronización pendiente: ${plural(transfers.pending)}.`,
      action: (
        <Button
          variant="secondary"
          onClick={() =>
            void PhotosTransfer.retry({}).then(readTransfers, () => undefined)
          }
        >
          Reintentar
        </Button>
      ),
    },
  };
  const { tone, text, action } = content[state];
  return (
    <div
      className={styles.banner}
      data-tone={tone}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <p>{text}</p>
      {action}
    </div>
  );
}
