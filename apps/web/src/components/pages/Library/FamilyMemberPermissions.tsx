import { FamilyPermissions as SharedPermissions } from '@photos/ui/FamilyPermissions';
import type { ComponentProps } from 'react';
import { api } from '../../../services/api';

export { PermissionFields } from '@photos/ui/FamilyPermissions';

export function FamilyPermissions(
  props: Omit<ComponentProps<typeof SharedPermissions>, 'api'>,
) {
  return <SharedPermissions {...props} api={api} />;
}
