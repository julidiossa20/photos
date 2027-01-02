import type { MapStatus } from '@photos/shared';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import styles from './PlacesPage.module.css';

type Service = 'tiles' | 'geocoding';

export function MapSettingsDialog({
  settings,
  onClose,
  onSaved,
}: {
  settings: MapStatus;
  onClose(): void;
  onSaved(): void;
}) {
  const [values, setValues] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const formErrors = useFormErrors();
  const [connection, setConnection] = useState<
    Partial<Record<Service, string>>
  >({});
  const recognize = values.recognizeLocal || values.allowGeocoding;

  async function save(backfill: boolean) {
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      const { backfill: _, photonConfigured: _configured, ...data } = values;
      await api.saveMapSettings(data);
      if (backfill) await api.resolveMapLocations();
      onSaved();
      onClose();
    } catch (failure) {
      setError(
        formErrors.show(formRef.current, failure) ?? errorMessage(failure),
      );
    } finally {
      setBusy(false);
    }
  }

  async function check(service: Service) {
    setBusy(true);
    setConnection({ ...connection, [service]: 'Comprobando…' });
    try {
      await api.checkMapConnection(service);
      setConnection({ ...connection, [service]: 'Disponible' });
    } catch (failure) {
      setConnection({ ...connection, [service]: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Mapas y ubicaciones"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        ref={formRef}
        className={styles.settings}
        onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <fieldset disabled={busy}>
          <legend>Mapa detallado</legend>
          <p>Recomendado para explorar países, ciudades, calles y edificios.</p>
          <label className={styles.check}>
            <input
              type="checkbox"
              name="allowTiles"
              checked={values.allowTiles}
              aria-describedby="map-tiles-consent"
              onChange={(event) => {
                const allowTiles = event.currentTarget.checked;
                setValues({
                  ...values,
                  allowTiles,
                  tiles: allowTiles ? 'openfreemap' : 'local',
                });
              }}
            />
            Autorizar y activar el mapa detallado
          </label>
          <p id="map-tiles-consent">
            El servicio gratuito recibe la zona del mapa que exploras. El mapa
            básico incluye nombres de países y ciudades.
          </p>
          <label>
            Apariencia
            <select
              name="theme"
              value={values.theme === 'streets' ? 'light' : values.theme}
              onChange={(event) => {
                const theme = event.currentTarget.value;
                if (theme === 'system' || theme === 'light' || theme === 'dark')
                  setValues({ ...values, theme });
              }}
            >
              <option value="system">Igual que Photos</option>
              <option value="light">Clara</option>
              <option value="dark">Oscura</option>
            </select>
          </label>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Reconocer nombres de lugares</legend>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={recognize}
              onChange={(event) => {
                const enabled = event.currentTarget.checked;
                setValues(
                  enabled
                    ? { ...values, recognizeLocal: true }
                    : {
                        ...values,
                        recognizeLocal: false,
                        geocoder: 'none',
                        allowGeocoding: false,
                        automatic: false,
                      },
                );
              }}
            />
            Identificar dónde se tomaron los recuerdos
          </label>
          <p>
            Photos puede identificar el país y sugerir una ciudad cercana sin
            enviar coordenadas. Las direcciones requieren un servicio adicional.
          </p>
        </fieldset>
        <details>
          <summary>Configuración avanzada</summary>
          <fieldset disabled={busy}>
            <legend>Cartografía externa · OpenFreeMap</legend>
            <p role="status">
              {values.allowTiles
                ? (connection.tiles ??
                  (settings.allowTiles
                    ? 'Activado'
                    : 'Guarda para activar el mapa detallado.'))
                : 'Desactivado'}
            </p>
            {values.allowTiles && settings.allowTiles && (
              <Button variant="secondary" onClick={() => void check('tiles')}>
                Comprobar conexión del mapa
              </Button>
            )}
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Direcciones · Photon privado</legend>
            <p role="status">
              {values.photonConfigured
                ? values.allowGeocoding
                  ? (connection.geocoding ??
                    (settings.allowGeocoding
                      ? 'Activado'
                      : 'Guarda para activar la búsqueda de direcciones.'))
                  : 'Desactivado'
                : 'Pendiente de configuración en el servidor (PHOTOS_PHOTON_URL).'}
            </p>
            {(values.photonConfigured || values.allowGeocoding) && (
              <>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    name="allowGeocoding"
                    checked={values.allowGeocoding}
                    aria-describedby="geocoding-consent"
                    onChange={(event) => {
                      const allowGeocoding = event.currentTarget.checked;
                      setValues({
                        ...values,
                        allowGeocoding,
                        geocoder: allowGeocoding ? 'photon' : 'none',
                        automatic: allowGeocoding,
                      });
                    }}
                  />
                  Autorizar el envío de coordenadas y búsquedas al servicio de
                  direcciones
                </label>
                <p id="geocoding-consent">
                  Photos envía coordenadas aproximadas para reconocer lugares y
                  el texto que escribas al buscar direcciones.
                </p>
              </>
            )}
            {values.photonConfigured && values.allowGeocoding && (
              <>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    name="automatic"
                    checked={values.automatic}
                    onChange={(event) =>
                      setValues({
                        ...values,
                        automatic: event.currentTarget.checked,
                      })
                    }
                  />
                  Reconocer direcciones de recuerdos nuevos o editados
                </label>
                {settings.allowGeocoding && (
                  <Button
                    variant="secondary"
                    onClick={() => void check('geocoding')}
                  >
                    Comprobar conexión de direcciones
                  </Button>
                )}
                <Button variant="secondary" onClick={() => void save(true)}>
                  Resolver ubicaciones pendientes
                </Button>
              </>
            )}
          </fieldset>
          <p>
            El mapa básico y el reconocimiento aproximado usan datos de Natural
            Earth incluidos en Photos.
          </p>
        </details>
        {settings.backfill && settings.photonConfigured && (
          <Feedback>La resolución de ubicaciones está en curso.</Feedback>
        )}
        {formErrors.summary}
        {error && <Feedback error>{error}</Feedback>}
        <Button type="submit" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar configuración'}
        </Button>
      </form>
    </Dialog>
  );
}
