import type { FamilyRole, FamilyStatus } from '@photos/shared';
import { createContext, useContext } from 'react';

export const familyRoleLabels: Record<FamilyRole, string> = {
  administrator: 'Administrador',
  reader: 'Miembro',
};

export const FamilyContext = createContext<FamilyStatus | undefined>(undefined);

export function useFamilyStatus() {
  return useContext(FamilyContext);
}
