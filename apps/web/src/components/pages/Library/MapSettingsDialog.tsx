import type { MapStatus } from '@photos/shared';
import { useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import styles from './PlacesPage.module.css';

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
  async function save(backfill: boolean) {
    setBusy(true);
    setError('');
    try {
      const { backfill: _, photonConfigured: _configured, ...data } = values;
      await api.saveMapSettings(data);
      if (backfill) await api.resolveMapLocations();
      onSaved();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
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
        className={styles.settings}
        onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <fieldset disabled={busy}>
          <legend>Cartografía</legend>
          <label>
            Proveedor
            <select
              value={values.tiles}
              onChange={(event) => {
                const tiles =
                  event.currentTarget.value === 'openfreemap'
                    ? 'openfreemap'
                    : 'local';
                setValues({ ...values, tiles, allowTiles: false });
              }}
            >
              <option value="local">Natural Earth · límites mundiales</option>
              <option value="openfreemap">
                OpenFreeMap · calles y edificios
              </option>
            </select>
          </label>
          {values.tiles === 'openfreemap' && (
            <>
              <p>
                Al explorar, OpenFreeMap recibe las teselas de la región
                consultada.
              </p>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={values.allowTiles}
                  onChange={(event) =>
                    setValues({
                      ...values,
                      allowTiles: event.currentTarget.checked,
                    })
                  }
                />
                Autorizar la cartografía externa
              </label>
            </>
          )}
          <label>
            Tema predeterminado
            <select
              value={values.theme}
              onChange={(event) => {
                const theme = event.currentTarget.value;
                if (
                  theme === 'system' ||
                  theme === 'streets' ||
                  theme === 'light' ||
                  theme === 'dark'
                )
                  setValues({ ...values, theme });
              }}
            >
              <option value="system">Tema de Photos</option>
              {values.tiles === 'openfreemap' && (
                <option value="streets">Calles</option>
              )}
              <option value="light">Claro</option>
              <option value="dark">Oscuro</option>
            </select>
          </label>
        </fieldset>
        <fieldset disabled={busy || !values.photonConfigured}>
          <legend>Nombres y direcciones</legend>
          <label>
            Proveedor
            <select
              value={values.geocoder}
              onChange={(event) =>
                setValues({
                  ...values,
                  geocoder:
                    event.currentTarget.value === 'photon' ? 'photon' : 'none',
                  allowGeocoding: false,
                  automatic: false,
                })
              }
            >
              <option value="none">Sin geocodificación</option>
              <option value="photon">Instancia privada de Photon</option>
            </select>
          </label>
          {values.geocoder === 'photon' && (
            <>
              <p>
                Photon recibe las coordenadas al resolver recuerdos y el texto
                al buscar una dirección.
              </p>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={values.allowGeocoding}
                  onChange={(event) =>
                    setValues({
                      ...values,
                      allowGeocoding: event.currentTarget.checked,
                      automatic: false,
                    })
                  }
                />
                Autorizar las consultas a Photon
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={values.automatic}
                  disabled={!values.allowGeocoding}
                  onChange={(event) =>
                    setValues({
                      ...values,
                      automatic: event.currentTarget.checked,
                    })
                  }
                />
                Resolver automáticamente ubicaciones nuevas o editadas
              </label>
            </>
          )}
        </fieldset>
        {!values.photonConfigured && (
          <p>
            Photon no está configurado. El mapa y la búsqueda local siguen
            disponibles.
          </p>
        )}
        {settings.backfill && (
          <Feedback>La resolución de ubicaciones está en curso.</Feedback>
        )}
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.toolbar}>
          <Button type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar configuración'}
          </Button>
          {values.allowGeocoding && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void save(true)}
            >
              Resolver ubicaciones pendientes
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
