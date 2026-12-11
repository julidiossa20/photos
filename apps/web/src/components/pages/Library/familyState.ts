import type { FamilyRole, FamilyStatus } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api } from '../../../services/api';

export const familyRoleLabels: Record<FamilyRole, string> = {
  administrator: 'Administrador',
  collaborator: 'Colaborador',
  reader: 'Lector',
};

export function useFamilyStatus() {
  const [status, setStatus] = useState<FamilyStatus>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const active = new AbortController();
    void api.familyStatus(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setStatus(value);
      },
      () => {
        if (!active.signal.aborted) setFailed(true);
      },
    );
    return () => active.abort();
  }, []);
  return { status, failed };
}
