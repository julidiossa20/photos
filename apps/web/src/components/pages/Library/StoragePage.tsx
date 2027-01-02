import { StorageOverviewPanel } from '@photos/ui/StorageOverview';
import { api } from '../../../services/api';
import { MediaMaintenance } from './MediaMaintenance';

export default function StoragePage() {
  return (
    <>
      <StorageOverviewPanel api={api} portal={false} />
      <MediaMaintenance />
    </>
  );
}
