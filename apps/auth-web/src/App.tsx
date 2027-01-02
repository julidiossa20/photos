import { isNative, nativeServerOrigin } from '@photos/native';
import { ServerSetupPage } from './components/pages/device/ServerSetup';
import { PortalRoutes } from './routes/PortalRoutes';

export function App() {
  if (isNative() && !nativeServerOrigin) return <ServerSetupPage />;
  return <PortalRoutes />;
}
