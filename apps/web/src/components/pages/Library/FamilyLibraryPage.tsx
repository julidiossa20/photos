import { useState } from 'react';
import { api, errorMessage, selectLibrary } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { familyRoleLabels, useFamilyStatus } from './familyState';
import styles from './LibraryUpload.module.css';

export default function FamilyLibraryPage() {
  const { status, failed } = useFamilyStatus();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function accept() {
    setBusy(true);
    setError('');
    try {
      await api.acceptFamily();
      const membership = await api.familyStatus();
      if (membership.role) selectLibrary(membership.role);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.management}>
      <PageHeading
        title="Biblioteca familiar"
        actions={<HelpLink article="family" topic="la biblioteca familiar" />}
      />
      {failed && (
        <Feedback error>No se pudo consultar la biblioteca familiar.</Feedback>
      )}
      {!status && !failed && <Feedback>Consultando tu membresía…</Feedback>}
      {error && <Feedback error>{error}</Feedback>}
      {status?.invited && (
        <Panel>
          <h2>Invitación pendiente</h2>
          <Button type="button" disabled={busy} onClick={() => void accept()}>
            Aceptar y abrir biblioteca familiar
          </Button>
        </Panel>
      )}
      {status?.role && (
        <Panel>
          <p>Tu rol es {familyRoleLabels[status.role].toLowerCase()}.</p>
          <Button
            type="button"
            onClick={() => selectLibrary(status.role ?? undefined)}
          >
            Abrir biblioteca familiar
          </Button>
          {status.role === 'administrator' && (
            <ButtonLink to="/profile#family-accounts" variant="secondary">
              Abrir Cuentas familiares y aportaciones
            </ButtonLink>
          )}
        </Panel>
      )}
      {status && !status.role && !status.invited && (
        <Panel>
          <p>La administración puede invitarte con el correo de tu cuenta.</p>
        </Panel>
      )}
    </div>
  );
}
