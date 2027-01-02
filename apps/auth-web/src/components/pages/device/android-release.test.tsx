// @vitest-environment jsdom
import type {
  AndroidBuilderStatus,
  AndroidBuildJob,
  AndroidIdentity,
  AndroidReleaseManifest,
  AndroidReleaseVerification,
} from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCaFile } from './AndroidIdentityAdmin';
import { manualReleaseForm, readManifestFile } from './AndroidManualPublish';
import { qrPath } from './AndroidQrCode';
import {
  AndroidReleaseAdmin,
  type AndroidReleaseClient,
} from './AndroidReleaseAdmin';

afterEach(cleanup);

const release: AndroidReleaseManifest = {
  applicationId: 'dev.julidiossa.photos',
  versionName: '1.0.0',
  versionCode: 10000,
  minSupportedVersionCode: 1,
  publishedAt: '2027-01-01T10:00:00.000Z',
  sizeBytes: 12 * 1024 ** 2,
  sha256: 'a'.repeat(64),
  downloadUrl: '/api/v1/android/release/apk',
  releaseNotes: ['Primera versión'],
  minAndroidSdk: 24,
  signerSha256: 'b'.repeat(64),
  validation: {
    verifiedAt: '2027-01-01T10:00:00.000Z',
    schemes: ['v2'],
    signerTrust: 'first',
  },
};

function job(values: Partial<AndroidBuildJob>): AndroidBuildJob {
  return {
    id: 'job-1',
    status: 'running',
    branch: 'develop',
    revision: 'c'.repeat(40),
    stage: null,
    percent: null,
    stages: {},
    message: null,
    error: null,
    versionName: null,
    versionCode: null,
    createdAt: '2027-01-02T10:00:00.000Z',
    startedAt: '2027-01-02T10:00:00.000Z',
    updatedAt: '2027-01-02T10:00:00.000Z',
    finishedAt: null,
    logAvailable: false,
    notice: null,
    ...values,
  };
}

const identity: AndroidIdentity = {
  instanceId: 'instance-1',
  applicationId: 'dev.julidiossa.photos',
  displayName: 'Photos Casa',
  origin: 'https://fotos.example.com',
  caPem: null,
  signerSha256: null,
  lockedAt: null,
  createdAt: '2027-01-01T09:00:00.000Z',
  applicationIdEditable: true,
};

function status(values: Partial<AndroidBuilderStatus>): AndroidBuilderStatus {
  return {
    runner: null,
    job: null,
    history: [],
    identity,
    deployed: { branch: 'develop', revision: 'c'.repeat(40) },
    publishedVersionCode: 10000,
    ...values,
  };
}

const runner = {
  id: 'runner-1',
  name: 'Portátil',
  helperVersion: '1.0.0',
  pairedAt: '2027-01-01T09:00:00.000Z',
  lastSeenAt: '2027-01-02T10:00:00.000Z',
  connected: true,
};

const started = (at: string) => ({ startedAt: at, finishedAt: at });

function client(builder: AndroidBuilderStatus) {
  return {
    listAndroidReleases: vi.fn(async () => ({ current: release })),
    androidReleaseDownloadUrl: () => '/api/v1/android/release/apk',
    retirePreviousAndroidReleases: vi.fn(async () => ({ removed: true })),
    verifyAndroidRelease: vi.fn(),
    publishAndroidRelease: vi.fn(),
    getAndroidBuilder: vi.fn(async () => builder),
    createAndroidBuilderPairing: vi.fn(async () => ({
      code: 'ABCD-EFGH',
      expiresAt: '2099-01-01T00:00:00.000Z',
    })),
    startAndroidBuild: vi.fn(async () => job({ status: 'queued' })),
    cancelAndroidBuild: vi.fn(async () => job({ status: 'cancelled' })),
    revokeAndroidBuilder: vi.fn(async () => ({ revoked: true })),
    getAndroidBuildLog: vi.fn(async () => '> gradle assembleRelease'),
    updateAndroidIdentity: vi.fn(async () => identity),
    exportAndroidIdentity: vi.fn(),
    importAndroidIdentity: vi.fn(async () => identity),
  } satisfies AndroidReleaseClient;
}

function show(api: AndroidReleaseClient) {
  return render(
    <MemoryRouter>
      <AndroidReleaseAdmin client={api} />
    </MemoryRouter>,
  );
}

describe('Generar y publicar APK', () => {
  it('muestra el resumen y desactiva el botón sin equipo de compilación', async () => {
    show(client(status({})));
    expect(await screen.findByText('Sin configurar')).toBeTruthy();
    expect(screen.getByText('1.0.0')).toBeTruthy();
    expect(screen.getByText('Photos Casa')).toBeTruthy();
    expect(screen.getByText('fotos.example.com')).toBeTruthy();
    expect(screen.getByText('develop')).toBeTruthy();
    expect(screen.getByText('Verificada')).toBeTruthy();
    const button = screen.getByRole('button', {
      name: 'Generar y publicar APK',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Configura primero el equipo/)).toBeTruthy();
    expect(screen.getByText('Descargar APK')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Instalar desde QR' }),
    ).toBeTruthy();
  });

  it('inicia la generación y avisa si no se conoce la revisión', async () => {
    const api = client(
      status({ runner, deployed: { branch: 'main', revision: null } }),
    );
    show(api);
    expect((await screen.findAllByText('Conectado')).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/No se conoce la revisión desplegada/),
    ).toBeTruthy();
    const button = screen.getByRole('button', {
      name: 'Generar y publicar APK',
    }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(api.startAndroidBuild).toHaveBeenCalledOnce());
  });

  it('muestra las 8 etapas con progreso determinado y permite cancelar', async () => {
    const api = client(
      status({
        runner,
        job: job({
          stage: 'gradle',
          percent: 50,
          message: 'Gradle',
          stages: {
            deployment: started('2027-01-02T10:00:00.000Z'),
            source: started('2027-01-02T10:00:01.000Z'),
            web: started('2027-01-02T10:00:02.000Z'),
            capacitor: started('2027-01-02T10:00:03.000Z'),
            gradle: { startedAt: '2027-01-02T10:00:04.000Z', finishedAt: null },
          },
        }),
      }),
    );
    const { container } = show(api);
    expect(
      await screen.findByText('Generando aplicación Android'),
    ).toBeTruthy();
    expect(container.querySelectorAll('.auth-android-stages li')).toHaveLength(
      8,
    );
    expect(
      container.querySelector('li[data-state="current"]')?.textContent,
    ).toContain('Compilando APK con Gradle');
    expect(screen.getByText(/4 de 8 completadas/)).toBeTruthy();
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('56');
    expect(bar.hasAttribute('data-indeterminate')).toBe(false);
    expect(
      screen.queryByRole('button', { name: 'Generar y publicar APK' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(api.cancelAndroidBuild).toHaveBeenCalledWith('job-1'),
    );
  });

  it('usa una barra indeterminada mientras espera al equipo', async () => {
    show(client(status({ runner, job: job({ status: 'queued' }) })));
    expect(await screen.findByText(/Esperando al equipo/)).toBeTruthy();
    expect(
      screen.getByRole('progressbar').getAttribute('data-indeterminate'),
    ).toBe('true');
  });

  it('informa del fallo, muestra los registros y reintenta', async () => {
    const api = client(
      status({
        runner,
        history: [
          job({
            status: 'failed',
            stage: 'sign',
            error: 'El certificado no coincide.',
            finishedAt: new Date().toISOString(),
            logAvailable: true,
            notice: 'Firma creada: haz una copia de recuperación.',
          }),
        ],
      }),
    );
    show(api);
    const alert = await screen.findByText(/Falló en «Firma y validación»/);
    expect(alert.textContent).toContain('no ha cambiado');
    expect(
      screen.getAllByText(/Firma creada: haz una copia/).length,
    ).toBeGreaterThan(0);
    fireEvent.click(
      screen.getByRole('button', { name: 'Consultar registros' }),
    );
    expect(await screen.findByText('> gradle assembleRelease')).toBeTruthy();
    expect(api.getAndroidBuildLog).toHaveBeenCalledWith('job-1');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(api.startAndroidBuild).toHaveBeenCalledOnce());
  });

  it('crea un código de emparejamiento con las instrucciones', async () => {
    show(client(status({})));
    await screen.findByText('Sin configurar');
    fireEvent.click(
      screen.getByRole('button', { name: 'Crear código de emparejamiento' }),
    );
    expect(await screen.findByText('ABCD-EFGH')).toBeTruthy();
    expect(screen.getByText(/android:builder -- pair/).textContent).toContain(
      'pair https://fotos.example.com ABCD-EFGH',
    );
  });
});

describe('Identidad de la aplicación', () => {
  it('bloquea el identificador tras la primera publicación', async () => {
    const api = client(
      status({
        identity: {
          ...identity,
          signerSha256: 'b'.repeat(64),
          lockedAt: '2027-01-01T10:00:00.000Z',
          applicationIdEditable: false,
        },
      }),
    );
    show(api);
    await screen.findByText('Sin configurar');
    const input = screen.getByLabelText(
      /Identificador de la app/,
    ) as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    fireEvent.change(screen.getByLabelText(/Nombre de la aplicación/), {
      target: { value: 'Fotos familia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar identidad' }));
    await waitFor(() =>
      expect(api.updateAndroidIdentity).toHaveBeenCalledWith({
        displayName: 'Fotos familia',
      }),
    );
  });

  it('rechaza certificados con clave privada', async () => {
    await expect(
      readCaFile(
        new Blob([
          '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
        ]),
      ),
    ).rejects.toThrow(/clave privada/);
    await expect(
      readCaFile(
        new Blob([
          '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----',
        ]),
      ),
    ).resolves.toContain('BEGIN CERTIFICATE');
  });
});

describe('Publicación manual', () => {
  it('valida el formulario y deja vacíos los campos opcionales', () => {
    const form = new FormData();
    form.set('manifest', new File(['{}'], 'release.txt'));
    form.set('versionCode', '5');
    form.set('minSupportedVersionCode', '6');
    form.set('releaseNotes', 'Copia de seguridad\n\nMenos batería ');
    const result = manualReleaseForm(form);
    expect(Object.keys(result.errors).sort()).toEqual([
      'apk',
      'manifest',
      'minSupportedVersionCode',
    ]);
    expect(result.upload).toBeUndefined();
  });

  it('envía solo los campos escritos junto al APK y el manifiesto', () => {
    const form = new FormData();
    const apk = new File(['apk'], 'photos.apk');
    const manifest = new File(['{}'], 'photos-1.2.0.release.json');
    form.set('apk', apk);
    form.set('manifest', manifest);
    form.set('versionName', '1.2.0');
    form.set('releaseNotes', 'Copia de seguridad\n\nMenos batería ');
    const result = manualReleaseForm(form);
    expect(result.errors).toEqual({});
    expect(result.upload).toEqual({
      apk,
      manifest,
      fields: {
        versionName: '1.2.0',
        releaseNotes: ['Copia de seguridad', 'Menos batería'],
      },
    });
  });

  it('lee el manifiesto generado para rellenar el formulario', async () => {
    const values = await readManifestFile(
      new Blob([
        `\uFEFF${JSON.stringify({
          versionName: '1.2.0',
          versionCode: 10200,
          releaseNotes: ['Uno', 'Dos'],
        })}`,
      ]),
    );
    expect(values).toMatchObject({
      versionName: '1.2.0',
      versionCode: '10200',
      minAndroidSdk: '',
      releaseNotes: 'Uno\nDos',
    });
    await expect(readManifestFile(new Blob(['[]']))).rejects.toThrow();
  });

  it('verifica, muestra las comprobaciones y publica tras confirmar', async () => {
    const api = client(status({ runner }));
    const verification: AndroidReleaseVerification = {
      ok: true,
      checks: [
        {
          id: 'signature',
          status: 'ok',
          label: 'Firma',
          message: 'Firma APK v2 válida.',
        },
        {
          id: 'signer',
          status: 'warning',
          label: 'Certificado de firma',
          message: 'Primera publicación.',
        },
      ],
      fields: {
        versionName: '1.2.0',
        versionCode: 10200,
        minSupportedVersionCode: 1,
        minAndroidSdk: 24,
        releaseNotes: [],
      },
    };
    api.verifyAndroidRelease.mockResolvedValue(verification);
    api.publishAndroidRelease.mockResolvedValue({
      ...release,
      versionName: '1.2.0',
    });
    const { container } = show(api);
    await screen.findAllByText('Conectado');
    const publish = screen.getByRole('button', {
      name: 'Publicar versión',
    }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    const apk = container.querySelector<HTMLInputElement>('input[name=apk]');
    if (!apk) throw new Error('missing apk input');
    fireEvent.change(apk, {
      target: { files: [new File(['apk'], 'photos.apk')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verificar APK' }));
    expect(await screen.findByText('Firma APK v2 válida.')).toBeTruthy();
    expect(screen.getByText('Primera publicación.')).toBeTruthy();
    await waitFor(() => expect(publish.disabled).toBe(false));
    fireEvent.click(publish);
    expect((await screen.findByRole('dialog')).textContent).toContain('1.2.0');
    fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Versión 1.2.0 publicada.')).toBeTruthy();
    expect(api.publishAndroidRelease).toHaveBeenCalledOnce();
  });
});

describe('Código QR de descarga', () => {
  it('genera un cuadrado con módulos oscuros', () => {
    const { size, path } = qrPath('https://fotos.example.com/api/v1/x.apk');
    expect(size).toBeGreaterThanOrEqual(21);
    expect(path.startsWith('M')).toBe(true);
  });
});
