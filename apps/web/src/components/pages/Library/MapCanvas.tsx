import {
  type MediaBounds,
  type PhotoPlace,
  wrapLongitude,
} from '@photos/shared';
import {
  FullscreenControl,
  Map as InteractiveMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { android, api } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { localMap, type MapLayer, mapResource, vectorMap } from './map-style';
import styles from './PlacesPage.module.css';

export type MapCamera = { longitude: number; latitude: number; zoom: number };
export type MapCommand = { camera: MapCamera } | { bounds: MediaBounds };
const maxLatitude = 85.051129;
const limitLat = (lat: number) =>
  Math.min(maxLatitude, Math.max(-maxLatitude, lat));
setWorkerUrl(workerUrl);

function visibleArea(map: InteractiveMap): MediaBounds {
  const b = map.getBounds();
  const world = b.getEast() - b.getWest() >= 360;
  return [
    world ? -180 : wrapLongitude(b.getWest()),
    b.getSouth() <= -maxLatitude + 0.00001 ? -90 : b.getSouth(),
    world ? 180 : wrapLongitude(b.getEast()),
    b.getNorth() >= maxLatitude - 0.00001 ? 90 : b.getNorth(),
  ];
}

function coordinates(map: InteractiveMap): MapCamera {
  const center = map.getCenter().wrap();
  return { longitude: center.lng, latitude: center.lat, zoom: map.getZoom() };
}

export default function MapCanvas({
  initial,
  layer,
  external,
  command,
  groups,
  onView,
  onPick,
  pin,
  onPin,
  compact = false,
}: {
  initial: MapCamera;
  layer: MapLayer;
  external: boolean;
  command?: MapCommand;
  groups?: PhotoPlace[];
  onView?: (area: MediaBounds, camera: MapCamera) => void;
  onPick?: (group: PhotoPlace) => void;
  pin?: { longitude: number; latitude: number };
  onPin?: (point: { longitude: number; latitude: number }) => void;
  compact?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<InteractiveMap>();
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState<'partial' | 'unavailable'>();
  const retryMap = useRef<() => void>(undefined);
  const camera = useRef(initial);
  const callbacks = useRef({ onView, onPick, onPin });
  useEffect(() => {
    callbacks.current = { onView, onPick, onPin };
  }, [onView, onPick, onPin]);

  useEffect(() => {
    if (!container.current) return;
    let instance: InteractiveMap;
    try {
      instance = new InteractiveMap({
        container: container.current,
        style: localMap(layer),
        center: [camera.current.longitude, limitLat(camera.current.latitude)],
        zoom: camera.current.zoom,
        minZoom: -1,
        maxZoom: 20,
        renderWorldCopies: true,
        transformRequest: mapResource,
        attributionControl: { compact: false },
        locale: {
          'NavigationControl.ZoomIn': 'Acercar mapa',
          'NavigationControl.ZoomOut': 'Alejar mapa',
          'NavigationControl.ResetBearing': 'Orientar al norte',
          'FullscreenControl.Enter': 'Ampliar a pantalla completa',
          'FullscreenControl.Exit': 'Salir de pantalla completa',
          'Map.Title': 'Mapa de recuerdos',
        },
      });
    } catch {
      setError(
        'El mapa interactivo requiere WebGL. Puedes consultar los recuerdos de la galería.',
      );
      return;
    }
    const announce = () => {
      camera.current = coordinates(instance);
      callbacks.current.onView?.(visibleArea(instance), camera.current);
    };
    instance.on('moveend', announce);
    instance.once('load', announce);
    instance.addControl(new NavigationControl(), 'top-right');
    if (!compact) instance.addControl(new FullscreenControl(), 'top-right');
    if (callbacks.current.onPin)
      instance.on('click', ({ lngLat }) =>
        callbacks.current.onPin?.({
          longitude: lngLat.wrap().lng,
          latitude: lngLat.lat,
        }),
      );
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(container.current);
    setMap(instance);
    let request: AbortController | undefined;
    setDetailError(undefined);
    const resourceError = () => setDetailError('partial');
    if (external) {
      retryMap.current = () => {
        request?.abort();
        const active = new AbortController();
        request = active;
        instance.off('error', resourceError);
        setDetailError(undefined);
        void vectorMap(layer, active.signal).then(
          (style) => {
            if (active.signal.aborted) return;
            instance.on('error', resourceError);
            instance.setStyle(style, { diff: false });
          },
          () => {
            if (active.signal.aborted) return;
            instance.setStyle(localMap(layer), { diff: false });
            setDetailError('unavailable');
          },
        );
      };
      retryMap.current();
    }
    return () => {
      request?.abort();
      retryMap.current = undefined;
      observer.disconnect();
      instance.remove();
    };
  }, [compact, external, layer]);

  useEffect(() => {
    if (!map || !command) return;
    if ('camera' in command) {
      const { latitude, longitude, zoom } = command.camera;
      map.jumpTo({ center: [longitude, limitLat(latitude)], zoom });
    } else {
      const [west, south, east, north] = command.bounds;
      map.fitBounds(
        [
          [west, limitLat(south)],
          [east < west ? east + 360 : east, limitLat(north)],
        ],
        { padding: 45, animate: false, maxZoom: 16 },
      );
    }
  }, [command, map]);

  useEffect(() => {
    if (!map) return;
    const markers = (groups ?? []).map((group) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = styles.marker ?? '';
      button.dataset.cluster = String(group.count > 1);
      button.setAttribute(
        'aria-label',
        group.count === 1
          ? 'Ver recuerdo en este punto'
          : `Grupo de ${group.count} recuerdos en esta zona`,
      );
      if (group.count === 1 && group.coverId && !android) {
        const image = document.createElement('img');
        image.src = api.mediaUrl(group.coverId, 'thumbnail');
        image.alt = '';
        image.loading = 'lazy';
        image.addEventListener('error', () => image.remove(), { once: true });
        button.append(image);
      }
      const count = document.createElement('span');
      count.textContent = String(group.count);
      button.append(count);
      button.addEventListener('click', () => callbacks.current.onPick?.(group));
      return new Marker({ element: button })
        .setLngLat([group.longitude, limitLat(group.latitude)])
        .addTo(map);
    });
    return () => {
      for (const marker of markers) marker.remove();
    };
  }, [groups, map]);

  useEffect(() => {
    if (!map || !pin) return;
    const marker = new Marker({ draggable: Boolean(callbacks.current.onPin) })
      .setLngLat([pin.longitude, limitLat(pin.latitude)])
      .addTo(map);
    marker.on('dragend', () => {
      const point = marker.getLngLat().wrap();
      callbacks.current.onPin?.({ longitude: point.lng, latitude: point.lat });
    });
    return () => {
      marker.remove();
    };
  }, [map, pin]);

  return (
    <>
      {error && <Feedback error>{error}</Feedback>}
      {external && detailError && (
        <div className={styles.toolbar}>
          <Feedback error>
            {detailError === 'partial'
              ? 'Algunos detalles del mapa no se pudieron cargar.'
              : 'El mapa detallado no está disponible. Se muestra el mapa básico.'}
          </Feedback>
          <Button variant="secondary" onClick={() => retryMap.current?.()}>
            Reintentar mapa detallado
          </Button>
        </div>
      )}
      <div
        className={compact ? styles.miniMap : styles.canvas}
        ref={container}
      />
    </>
  );
}
