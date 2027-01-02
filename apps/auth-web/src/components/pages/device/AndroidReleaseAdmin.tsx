import type { ApiError } from '@photos/api-client';
import {
  type AndroidReleaseFields,
  type AndroidReleaseManifest,
  androidReleaseFieldsSchema,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { FilePicker } from '@photos/ui/FilePicker';
import { FormField } from '@photos/ui/FormField';
import { InputField } from '@photos/ui/InputField';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { AndroidDownload, type AndroidDownloadClient } from './AndroidDownload';

export interface AndroidReleaseClient extends AndroidDownloadClient {
  publishAndroidRelease(
    file: Blob,
    fields: AndroidReleaseFields,
    signal?: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<AndroidReleaseManifest>;
  retirePreviousAndroidReleases(): Promise<unknown>;
}

type FieldName =
  | 'apk'
  | 'versionName'
  | 'versionCode'
  | 'minSupportedVersionCode'
  | 'minAndroidSdk'
  | 'releaseNotes';

const messages: Record<Exclude<FieldName, 'apk'>, string> = {
  versionName: 'Usa letras, números, puntos o guiones (máximo 40).',
  versionCode: 'Escribe un número entero positivo.',
  minSupportedVersionCode:
    'Escribe un número entero positivo, no mayor que el código de versión.',
  minAndroidSdk: 'Escribe un nivel de API entre 21 y 100.',
  releaseNotes: 'Cada novedad admite 500 caracteres y hasta 50 líneas.',
};

/** Reads the form into release fields and per-field errors. */
export function releaseForm(form: FormData) {
  const errors: Partial<Record<FieldName, string>> = {};
  const apk = form.get('apk');
  if (!(apk instanceof File) || apk.size === 0)
    errors.apk = 'Elige el archivo APK firmado.';
  else if (!apk.name.toLowerCase().endsWith('.apk'))
    errors.apk = 'El archivo debe tener la extensión .apk.';
  const text = (name: string) => String(form.get(name) ?? '').trim();
  const parsed = androidReleaseFieldsSchema.safeParse({
    versionName: text('versionName'),
    versionCode: text('versionCode'),
    minSupportedVersionCode: text('minSupportedVersionCode'),
    minAndroidSdk: text('minAndroidSdk'),
    releaseNotes: text('releaseNotes')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  });
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as Exclude<FieldName, 'apk'>;
      if (field in messages) errors[field] ??= messages[field];
    }
  else if (parsed.data.minSupportedVersionCode > parsed.data.versionCode)
    errors.minSupportedVersionCode = messages.minSupportedVersionCode;
  return {
    errors,
    apk: apk instanceof File ? apk : undefined,
    fields: parsed.success ? parsed.data : undefined,
  };
}

/** Administration card to publish a signed APK and retire older ones. */
export function AndroidReleaseAdmin({
  client,
}: {
  client: AndroidReleaseClient;
}) {
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [progress, setProgress] = useState<{ loaded: number; total: number }>();
  const [busy, setBusy] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((value) => value + 1), []);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(''), 8000);
    return () => window.clearTimeout(timer);
  }, [done]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setDone('');
    const form = event.currentTarget;
    const result = releaseForm(new FormData(form));
    setErrors(result.errors);
    if (!result.apk || !result.fields || Object.keys(result.errors).length) {
      form
        .querySelector<HTMLElement>('[aria-invalid="true"], input[type=file]')
        ?.focus();
      return;
    }
    setBusy(true);
    try {
      const manifest = await client.publishAndroidRelease(
        result.apk,
        result.fields,
        undefined,
        (loaded, total) => setProgress({ loaded, total }),
      );
      setDone(`Versión ${manifest.versionName} publicada.`);
      form.reset();
      refresh();
    } catch (failure) {
      setProblem(
        (failure as ApiError | Error).message ||
          'No se pudo publicar la versión.',
      );
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }

  return (
    <Card
      title="Aplicación Android"
      description="Publica el APK firmado que descargarán la web y la app. Solo administración."
    >
      <AndroidDownload key={generation} client={client} />
      <form className="auth-android-release" noValidate onSubmit={submit}>
        <FilePicker
          label="APK firmado"
          name="apk"
          accept=".apk,application/vnd.android.package-archive"
          hint={errors.apk ?? 'Archivo .apk de la versión release.'}
          aria-invalid={errors.apk ? true : undefined}
          required
        />
        {errors.apk && <Feedback error>{errors.apk}</Feedback>}
        <InputField
          label="Nombre de versión"
          name="versionName"
          required
          maxLength={40}
          placeholder="1.4.0"
          error={errors.versionName}
        />
        <InputField
          label="Código de versión"
          name="versionCode"
          type="number"
          inputMode="numeric"
          required
          min={1}
          step={1}
          hint="Entero positivo; debe ser mayor que el publicado."
          error={errors.versionCode}
        />
        <InputField
          label="Código mínimo admitido"
          name="minSupportedVersionCode"
          type="number"
          inputMode="numeric"
          required
          min={1}
          step={1}
          hint="Las apps instaladas por debajo de este código deberán actualizarse."
          error={errors.minSupportedVersionCode}
        />
        <InputField
          label="Android mínimo (nivel de API)"
          name="minAndroidSdk"
          type="number"
          inputMode="numeric"
          required
          min={21}
          max={100}
          step={1}
          defaultValue={24}
          error={errors.minAndroidSdk}
        />
        <FormField
          label="Novedades"
          hint="Opcional. Una novedad por línea."
          error={errors.releaseNotes}
        >
          {(control) => <textarea {...control} name="releaseNotes" rows={4} />}
        </FormField>
        {busy && progress && progress.total > 0 && (
          <ProgressBar
            value={progress.loaded}
            max={progress.total}
            label="Subida del APK"
          />
        )}
        {problem && <Feedback error>{problem}</Feedback>}
        {done && <Feedback>{done}</Feedback>}
        <div className="auth-android-actions">
          <Button type="submit" disabled={busy}>
            {busy ? 'Publicando…' : 'Publicar versión'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => setRetiring(true)}
          >
            Retirar versiones anteriores
          </Button>
        </div>
      </form>
      {retiring && (
        <ConfirmDialog
          title="¿Retirar versiones anteriores?"
          message="Se borrarán del servidor los APK anteriores a la versión publicada. La versión actual sigue disponible."
          confirmLabel="Retirar"
          danger
          onConfirm={async () => {
            await client.retirePreviousAndroidReleases();
            setDone('Versiones anteriores retiradas.');
          }}
          onClose={() => setRetiring(false)}
        />
      )}
    </Card>
  );
}
