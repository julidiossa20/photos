import { StorageOverviewPanel } from '@photos/ui/StorageOverview';
import { api } from '../../../services/api';

export default function StoragePage() {
  return <StorageOverviewPanel api={api} portal={false} />;
}
