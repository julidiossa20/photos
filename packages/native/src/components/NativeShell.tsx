import type { FamilyStatus } from '@photos/shared';
import { useEffect, useState } from 'react';
import {
  type ModuleId,
  moduleOrder,
  modulePaths,
  pickModule,
  rememberModule,
} from '../modules';
import { nativeServerOrigin } from '../nativeApi';
import { ShareTargetSheet } from '../panels/ShareTargetSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { LockScreen } from './LockScreen';
import { ModuleNav } from './ModuleNav';
import { type ReleaseClient, UpdateGate } from './Updates';
import './native-shell.css';

export interface ShellClient extends ReleaseClient {
  familyStatus(signal?: AbortSignal): Promise<FamilyStatus>;
  logout(): Promise<void>;
}

/**
 * Android-only chrome shared by every bundled module: module switcher,
 * connectivity banner, biometric lock and update prompt. Mount it once next
 * to the module root, and only when `isNative()`.
 */
export default function NativeShell({
  module,
  client,
}: {
  module: ModuleId;
  client: ShellClient;
}) {
  const [family, setFamily] = useState<FamilyStatus>();
  useEffect(() => {
    if (!family) return;
    document.documentElement.dataset.nativeShell = '';
    return () => {
      delete document.documentElement.dataset.nativeShell;
    };
  }, [family]);
  useEffect(() => {
    const controller = new AbortController();
    client.familyStatus(controller.signal).then(
      (status) => {
        if (controller.signal.aborted) return;
        const allowed = status.applications ?? ['photos'];
        const app = moduleOrder.find((id) => id === module);
        if (app && !allowed.includes(app)) {
          window.location.replace(modulePaths[pickModule(null, allowed)]);
          return;
        }
        rememberModule(module, nativeServerOrigin);
        setFamily(status);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [client, module]);
  return (
    <>
      <ConnectivityBanner />
      {family && (
        <>
          <ModuleNav current={module} applications={family.applications} />
          <UpdateGate client={client} />
          <ShareTargetSheet />
        </>
      )}
      <LockScreen logout={() => client.logout()} />
    </>
  );
}
