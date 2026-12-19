import PortalHelp from '@photos/auth-web/help/HelpPage';
import { libraryRouteAllowed } from '../../../services/api';

export default function HelpPage() {
  return (
    <PortalHelp allowDestination={(path) => libraryRouteAllowed(path, '')} />
  );
}
