import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { FilePicker } from '@photos/ui/FilePicker';
import { InputField } from '@photos/ui/InputField';
import { type FormEvent, useState } from 'react';
import { readText } from './AndroidManualPublish';
import type { AndroidIdentity, AndroidIdentityExport } from './androidBuilder';

export interface AndroidIdentityClient {
  updateAndroidIdentity(input: {
    applicationId?: string;
    displayName?: string;
    caPem?: string | null;
  }): Promise<AndroidIdentity>;
  exportAndroidIdentity(): Promise<AndroidIdentityExport>;
  importAndroidIdentity(
    identity: AndroidIdentityExport,
  ): Promise<AndroidIdentity>;
}

const message = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message ? failure.message : fallback;

/** Reads a public CA certificate; private keys are refused before upload. */
export async function readCaFile(file: Blob) {
  const text = (await readText(file)).replace(/^\uFEFF/, '').trim();
  if (/PRIVATE KEY/.test(text))
    throw new Error(
      'El archivo contiene una clave privada. Sube solo el certificado público de la CA.',
    );
  if (
    !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(text)
  )
    throw new Error('Elige un certificado PEM (-----BEGIN CERTIFICATE-----).');
  return `${text}\n`;
}

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([`${JSON.stringify(data, null, 2)}\n`], {
      type: 'application/json',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Identity of this deployment's app: package, name, CA and backup. */
export function AndroidIdentityAdmin({
  client,
  identity,
  onChange,
}: {
  client: AndroidIdentityClient;
  identity: AndroidIdentity;
  onChange(): void;
}) {
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState<AndroidIdentityExport>();

  async function run(work: () => Promise<string>, fallback: string) {
    setProblem('');
    setDone('');
    setBusy(true);
    try {
      setDone(await work());
      onChange();
    } catch (failure) {
      setProblem(message(failure, fallback));
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get('displayName') ?? '').trim();
    const applicationId = String(form.get('applicationId') ?? '').trim();
    if (!displayName) {
      setProblem('Escribe el nombre de la aplicación.');
      return;
    }
    void run(async () => {
      await client.updateAndroidIdentity({
        displayName,
        ...(identity.applicationIdEditable &&
        applicationId &&
        applicationId !== identity.applicationId
          ? { applicationId }
          : {}),
      });
      return 'Identidad guardada.';
    }, 'No se pudo guardar la identidad.');
  }

  return (
    <div className="auth-android-identity">
      <form className="auth-android-identity" noValidate onSubmit={save}>
        <InputField
          label="Nombre de la aplicación"
          name="displayName"
          required
          maxLength={50}
          defaultValue={identity.displayName}
          hint="Se muestra bajo el icono del teléfono. Puedes cambiarlo siempre."
        />
        <InputField
          label="Identificador de la app (applicationId)"
          name="applicationId"
          maxLength={255}
          defaultValue={identity.applicationId}
          readOnly={!identity.applicationIdEditable}
          hint={
            identity.applicationIdEditable
              ? 'Solo se puede cambiar antes de la primera publicación.'
              : 'Fijado por la primera publicación: las apps instaladas dependen de él.'
          }
        />
        <div className="auth-android-actions">
          <Button type="submit" variant="secondary" disabled={busy}>
            Guardar identidad
          </Button>
        </div>
      </form>
      <dl className="auth-settings-facts">
        <dt>Instancia</dt>
        <dd>
          <code>{identity.instanceId}</code>
        </dd>
        <dt>Servidor</dt>
        <dd>{identity.origin ?? 'Sin origen público configurado'}</dd>
        <dt>Firmante</dt>
        <dd>
          {identity.signerSha256 ? (
            <code>{identity.signerSha256}</code>
          ) : (
            'Se fijará en la primera publicación'
          )}
        </dd>
        <dt>CA pública</dt>
        <dd>{identity.caPem ? 'Configurada' : 'No configurada'}</dd>
      </dl>
      <FilePicker
        label="Certificado público de la CA"
        name="caPem"
        accept=".pem,.crt,.cer"
        hint="Opcional. Solo si el servidor usa una CA privada. Nunca subas claves privadas."
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file)
            void run(async () => {
              await client.updateAndroidIdentity({
                caPem: await readCaFile(file),
              });
              return 'Certificado de la CA guardado.';
            }, 'No se pudo guardar el certificado.');
        }}
      />
      <div className="auth-android-actions">
        {identity.caPem && (
          <Button
            variant="subtle"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await client.updateAndroidIdentity({ caPem: null });
                return 'Certificado de la CA quitado.';
              }, 'No se pudo quitar el certificado.')
            }
          >
            Quitar la CA
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              download(
                `android-identity-${identity.applicationId}.json`,
                await client.exportAndroidIdentity(),
              );
              return 'Identidad exportada. Guárdala junto a la copia de tus claves.';
            }, 'No se pudo exportar la identidad.')
          }
        >
          Exportar identidad
        </Button>
      </div>
      <FilePicker
        label="Importar identidad"
        name="identity"
        accept=".json,application/json"
        hint="Recupera la identidad exportada de esta instancia (sin secretos)."
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (!file) return;
          readText(file).then(
            (text) => {
              try {
                setImporting(JSON.parse(text) as AndroidIdentityExport);
              } catch {
                setProblem('El archivo de identidad no es un JSON válido.');
              }
            },
            () => setProblem('No se pudo leer el archivo de identidad.'),
          );
          event.currentTarget.value = '';
        }}
      />
      {problem && <Feedback error>{problem}</Feedback>}
      {done && <Feedback>{done}</Feedback>}
      {importing && (
        <ConfirmDialog
          title="¿Importar la identidad?"
          message="La app de esta instancia usará el identificador y el firmante del archivo. Hazlo solo para recuperar esta misma instancia."
          confirmLabel="Importar"
          onConfirm={async () => {
            await client.importAndroidIdentity(importing);
            setDone('Identidad importada.');
            onChange();
          }}
          onClose={() => setImporting(undefined)}
        />
      )}
    </div>
  );
}
