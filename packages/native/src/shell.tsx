import { createRoot } from 'react-dom/client';
import type { ShellClient } from './components/NativeShell';
import type { ModuleId } from './modules';
import { isNative } from './plugins/core';

/**
 * Mounts the Android chrome in its own root so module routers stay untouched.
 * Does nothing in a browser; the shell code is loaded only inside the app.
 */
export function mountNativeShell(module: ModuleId, client: ShellClient) {
  if (!isNative()) return;
  const host = document.createElement('div');
  host.id = 'photos-native-shell';
  document.body.append(host);
  void import('./components/NativeShell').then(({ default: NativeShell }) => {
    createRoot(host).render(<NativeShell module={module} client={client} />);
  });
}
