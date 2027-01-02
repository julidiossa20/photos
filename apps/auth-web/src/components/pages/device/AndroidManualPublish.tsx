import { ApiError, type AndroidReleaseUpload } from '@photos/api-client';
import {
  type AndroidReleaseFields,
  type AndroidReleaseManifest,
  type AndroidReleaseVerification,
  androidReleaseFieldsSchema,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { FilePicker } from '@photos/ui/FilePicker';
import { FormField } from '@photos/ui/FormField';
import { InputField } from '@photos/ui/InputField';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { type FormEvent, useRef, useState } from 'react';

type UploadProgress = (loaded: number, total: number) => void;

export interface AndroidManualPublishClient {
  verifyAndroidRelease(
    input: AndroidReleaseUpload,
    signal?: AbortSignal,
    onProgress?: UploadProgress,
  ): Promise<AndroidReleaseVerification>;
  publishAndroidRelease(
    input: AndroidReleaseUpload,
    signal?: AbortSignal,
    onProgress?: UploadProgress,
  ): Promise<AndroidReleaseManifest>;
}

type FieldName =
  | 'apk'
  | 'manifest'
  | 'versionName'
  | 'versionCode'
  | 'minSupportedVersionCode'
  | 'minAndroidSdk'
  | 'releaseNotes';

const messages: Partial<Record<FieldName, string>> = {
  versionName: 'Usa letras, números, puntos o guiones (máximo 40).',
  versionCode: 'Escribe un número entero positivo.',
  minSupportedVersionCode:
    'Escribe un número entero positivo, no mayor que el código de versión.',
  minAndroidSdk: 'Escribe un nivel de API entre 21 y 100.',
  releaseNotes: 'Cada novedad admite 500 caracteres y hasta 50 líneas.',
};

const editable = [
  'versionName',
  'versionCode',
  'minSupportedVersionCode',
  'minAndroidSdk',
] as const;

/**
 * Reads the manual publish form. Every field is optional: the manifest and
 * the APK fill what is left empty, and the server checks them all again.
 */
export function manualReleaseForm(form: FormData) {
  const errors: Partial<Record<FieldName, string>> = {};
  const apk = form.get('apk');
  if (!(apk instanceof File) || apk.size === 0)
    errors.apk = 'Elige el archivo APK firmado.';
  else if (!apk.name.toLowerCase().endsWith('.apk'))
    errors.apk = 'El archivo debe tener la extensión .apk.';
  const manifest = form.get('manifest');
  const hasManifest = manifest instanceof File && manifest.size > 0;
  if (hasManifest && !manifest.name.toLowerCase().endsWith('.json'))
    errors.manifest = 'El manifiesto debe ser el archivo .release.json.';
  const text = (name: string) => String(form.get(name) ?? '').trim();
  const fields: Partial<AndroidReleaseFields> = {};
  const shape = androidReleaseFieldsSchema.shape;
  for (const name of editable) {
    const value = text(name);
    if (!value) continue;
    const parsed = shape[name].safeParse(value);
    if (parsed.success) Object.assign(fields, { [name]: parsed.data });
    else errors[name] = messages[name];
  }
  const notes = text('releaseNotes')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (notes.length) {
    const parsed = shape.releaseNotes.safeParse(notes);
    if (parsed.success) fields.releaseNotes = parsed.data;
    else errors.releaseNotes = messages.releaseNotes;
  }
  if (
    fields.versionCode !== undefined &&
    fields.minSupportedVersionCode !== undefined &&
    Number(fields.minSupportedVersionCode) > Number(fields.versionCode)
  )
    errors.minSupportedVersionCode = messages.minSupportedVersionCode;
  return {
    errors,
    upload:
      apk instanceof File && !Object.keys(errors).length
        ? ({
            apk,
            manifest: hasManifest ? manifest : undefined,
            fields,
          } satisfies AndroidReleaseUpload)
        : undefined,
  };
}

/** Text of a selected file (FileReader also works in older WebViews). */
export function readText(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Values of the generated release manifest used to prefill the form. */
export async function readManifestFile(file: Blob) {
  const data: unknown = JSON.parse(
    (await readText(file)).replace(/^\uFEFF/, ''),
  );
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error('El manifiesto no tiene el formato esperado.');
  const record = data as Record<string, unknown>;
  const value = (name: string) =>
    typeof record[name] === 'string' || typeof record[name] === 'number'
      ? String(record[name])
      : '';
  return {
    versionName: value('versionName'),
    versionCode: value('versionCode'),
    minSupportedVersionCode: value('minSupportedVersionCode'),
    minAndroidSdk: value('minAndroidSdk'),
    releaseNotes: Array.isArray(record.releaseNotes)
      ? record.releaseNotes
          .filter((note) => typeof note === 'string')
          .join('\n')
      : '',
  };
}

const tones = { ok: 'success', warning: 'warning', error: 'danger' } as const;
const statusLabels = { ok: 'Correcto', warning: 'Aviso', error: 'Error' };

function Checks({ checks }: { checks: AndroidReleaseVerification['checks'] }) {
  return (
    <ul className="auth-android-checks" aria-label="Comprobaciones del APK">
      {checks.map((check, index) => (
        <li key={`${check.id}-${index}`}>
          <StatusBadge tone={tones[check.status]}>
            {statusLabels[check.status]}
          </StatusBadge>
          <span>
            <strong>{check.label}</strong>
            <small>{check.message}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

function failureMessage(failure: unknown, fallback: string) {
  if (failure instanceof ApiError && failure.issues?.length)
    return `${failure.message} ${failure.issues.map((issue) => issue.message).join(' ')}`;
  return failure instanceof Error && failure.message
    ? failure.message
    : fallback;
}

/** Manual publish: APK plus its manifest, verified before confirming. */
export function AndroidManualPublish({
  client,
  onPublished,
}: {
  client: AndroidManualPublishClient;
  onPublished(manifest: AndroidReleaseManifest): void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [problem, setProblem] = useState('');
  const [progress, setProgress] = useState<{ loaded: number; total: number }>();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<{
    upload: AndroidReleaseUpload;
    result: AndroidReleaseVerification;
  }>();
  const [confirming, setConfirming] = useState(false);

  function changed() {
    setChecked(undefined);
    setProblem('');
  }

  async function prefill(file: File | undefined) {
    changed();
    const form = formRef.current;
    if (!file || !form) return;
    try {
      const values = await readManifestFile(file);
      for (const [name, value] of Object.entries(values)) {
        const control = form.elements.namedItem(name);
        if (
          control instanceof HTMLInputElement ||
          control instanceof HTMLTextAreaElement
        )
          control.value = value;
      }
      setErrors((current) => ({ ...current, manifest: undefined }));
    } catch {
      setErrors((current) => ({
        ...current,
        manifest:
          'No se pudo leer el manifiesto. Elige el .release.json generado.',
      }));
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    changed();
    const form = event.currentTarget;
    const data = new FormData(form);
    for (const input of form.querySelectorAll<HTMLInputElement>(
      'input[type=file]',
    )) {
      const file = input.files?.[0];
      if (file) data.set(input.name, file);
    }
    const result = manualReleaseForm(data);
    setErrors(result.errors);
    if (!result.upload) {
      form.querySelector<HTMLElement>('[aria-invalid="true"], input')?.focus();
      return;
    }
    setBusy(true);
    try {
      const verification = await client.verifyAndroidRelease(
        result.upload,
        undefined,
        (loaded, total) => setProgress({ loaded, total }),
      );
      setChecked({ upload: result.upload, result: verification });
    } catch (failure) {
      setProblem(failureMessage(failure, 'No se pudo verificar el APK.'));
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }

  const verified = checked?.result;
  return (
    <form
      ref={formRef}
      className="auth-android-release"
      noValidate
      onSubmit={verify}
    >
      <p>
        Usa esta opción si generaste el APK en tu ordenador con{' '}
        <code>npm run android:release</code>. Elige el APK y su manifiesto{' '}
        <code>photos-&lt;versión&gt;.release.json</code>.
      </p>
      <FilePicker
        label="APK firmado"
        name="apk"
        accept=".apk,application/vnd.android.package-archive"
        hint={errors.apk ?? 'Archivo .apk de la versión release.'}
        aria-invalid={errors.apk ? true : undefined}
        onChange={changed}
      />
      {errors.apk && <Feedback error>{errors.apk}</Feedback>}
      <FilePicker
        label="Manifiesto de la versión"
        name="manifest"
        accept=".json,application/json"
        hint={errors.manifest ?? 'Opcional. Rellena los datos de la versión.'}
        aria-invalid={errors.manifest ? true : undefined}
        onChange={(event) => void prefill(event.currentTarget.files?.[0])}
      />
      {errors.manifest && <Feedback error>{errors.manifest}</Feedback>}
      <details className="auth-android-fields">
        <summary>Datos de la versión</summary>
        <p>Opcional. Se completan con el manifiesto y el propio APK.</p>
        <InputField
          label="Nombre de versión"
          name="versionName"
          maxLength={40}
          placeholder="1.4.0"
          error={errors.versionName}
          onChange={changed}
        />
        <InputField
          label="Código de versión"
          name="versionCode"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          error={errors.versionCode}
          onChange={changed}
        />
        <InputField
          label="Código mínimo admitido"
          name="minSupportedVersionCode"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          hint="Las apps instaladas por debajo de este código deberán actualizarse."
          error={errors.minSupportedVersionCode}
          onChange={changed}
        />
        <InputField
          label="Android mínimo (nivel de API)"
          name="minAndroidSdk"
          type="number"
          inputMode="numeric"
          min={21}
          max={100}
          step={1}
          error={errors.minAndroidSdk}
          onChange={changed}
        />
        <FormField
          label="Novedades"
          hint="Una novedad por línea."
          error={errors.releaseNotes}
        >
          {(control) => (
            <textarea
              {...control}
              name="releaseNotes"
              rows={4}
              onChange={changed}
            />
          )}
        </FormField>
      </details>
      {busy && progress && progress.total > 0 && (
        <ProgressBar
          value={progress.loaded}
          max={progress.total}
          label="Subida del APK"
        />
      )}
      {verified && <Checks checks={verified.checks} />}
      {verified && !verified.ok && (
        <Feedback error>
          El APK no se puede publicar. Corrige los errores marcados.
        </Feedback>
      )}
      {problem && <Feedback error>{problem}</Feedback>}
      <div className="auth-android-actions">
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy && !confirming ? 'Verificando…' : 'Verificar APK'}
        </Button>
        <Button
          type="button"
          disabled={busy || !verified?.ok}
          onClick={() => setConfirming(true)}
        >
          Publicar versión
        </Button>
      </div>
      {confirming && checked && (
        <ConfirmDialog
          title="¿Publicar esta versión?"
          message={`Se publicará la versión ${checked.result.fields?.versionName ?? ''} y los dispositivos la recibirán como actualización. La versión actual pasará a ser la anterior.`}
          confirmLabel="Publicar"
          onConfirm={async () => {
            try {
              const manifest = await client.publishAndroidRelease(
                checked.upload,
              );
              setChecked(undefined);
              formRef.current?.reset();
              onPublished(manifest);
            } catch (failure) {
              throw new Error(
                failureMessage(failure, 'No se pudo publicar la versión.'),
              );
            }
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </form>
  );
}
