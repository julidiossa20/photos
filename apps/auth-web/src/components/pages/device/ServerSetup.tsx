import {
  defaultServerOrigin,
  probeServerOrigin,
  saveServerOrigin,
  serverIsFixed,
  validateServerOrigin,
} from '@photos/native';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { type FormEvent, useState } from 'react';

/**
 * Chooses the Photos server used by the Android app. The server is probed
 * before it is saved, so no credentials reach an unverified origin. An APK built for
 * one deployment (fixed server) only shows it.
 */
export function ServerSetup({
  current,
  leave,
  reload = (url) => window.location.replace(url),
}: {
  current?: string;
  leave?(): Promise<void>;
  reload?(url: string): void;
}) {
  const [value, setValue] = useState(current ?? defaultServerOrigin() ?? '');
  const [fieldError, setFieldError] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string>();

  if (current && serverIsFixed())
    return (
      <p>
        Servidor: <strong>{current}</strong>. Esta aplicación está configurada
        para este servidor.
      </p>
    );

  async function save(origin: string) {
    if (current) await leave?.().catch(() => undefined);
    await saveServerOrigin(origin);
    reload('/auth/');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setProblem('');
    const check = validateServerOrigin(value);
    if (!check.ok) {
      setFieldError(check.message);
      return;
    }
    setFieldError('');
    if (check.origin === current) {
      setProblem('La aplicación ya usa este servidor.');
      return;
    }
    setBusy(true);
    try {
      const probe = await probeServerOrigin(check.origin);
      if (!probe.ok) {
        setProblem(probe.message);
        return;
      }
      if (current) setPending(check.origin);
      else await save(check.origin);
    } catch {
      setProblem('No se pudo guardar el servidor. Vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-server-form" noValidate onSubmit={submit}>
      {current && (
        <p>
          Servidor actual: <strong>{current}</strong>
        </p>
      )}
      <InputField
        label="Dirección del servidor"
        name="origin"
        type="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="url"
        required
        maxLength={253}
        placeholder="https://fotos.ejemplo.com"
        hint="Solo https y el dominio, sin rutas. Lo comprobamos antes de enviar tus datos."
        value={value}
        error={fieldError}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          setFieldError('');
        }}
      />
      {problem && <Feedback error>{problem}</Feedback>}
      {busy && <Feedback>Comprobando el servidor…</Feedback>}
      <Button type="submit" disabled={busy}>
        {current ? 'Cambiar servidor' : 'Conectar'}
      </Button>
      {pending && (
        <ConfirmDialog
          title="¿Cambiar de servidor?"
          message={`Se cerrará la sesión en ${current} y se descartarán las subidas pendientes y el estado de la copia de seguridad de ese servidor. Después iniciarás sesión en ${pending}.`}
          confirmLabel="Cambiar y cerrar sesión"
          danger
          onConfirm={() => save(pending)}
          onClose={() => setPending(undefined)}
        />
      )}
    </form>
  );
}

/** First screen of the Android app when no server has been confirmed. */
export function ServerSetupPage() {
  return (
    <main className="auth-server-page">
      <section className="auth-server-card">
        <h1>Conecta con tu servidor</h1>
        <p>
          Escribe la dirección de Photos que usa tu familia. Puedes cambiarla
          más tarde en Configuración.
        </p>
        <ServerSetup />
      </section>
    </main>
  );
}
