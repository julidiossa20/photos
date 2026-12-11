import type { MediaBounds, PhotoPlace } from '@photos/shared';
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
  return [
    Math.max(-180, b.getWest()),
    Math.max(-90, b.getSouth()),
    Math.min(180, b.getEast()),
    Math.min(90, b.getNorth()),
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
        style: external ? vectorMap(layer) : localMap(layer),
        center: [camera.current.longitude, limitLat(camera.current.latitude)],
        zoom: camera.current.zoom,
        minZoom: -1,
        maxZoom: 20,
        renderWorldCopies: false,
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
    let usingExternal = external;
    let failures = 0;
    if (layer === 'dark')
      instance.on('style.load', () => {
        for (const style of instance.getStyle()?.layers ?? []) {
          if (style.type !== 'symbol' || !style.layout?.['text-field'])
            continue;
          instance.setPaintProperty(style.id, 'text-color', '#c4d2cc');
          instance.setPaintProperty(style.id, 'text-halo-color', '#222b28');
        }
      });
    const announce = () => {
      camera.current = coordinates(instance);
      callbacks.current.onView?.(visibleArea(instance), camera.current);
    };
    instance.on('moveend', announce);
    instance.once('load', announce);
    instance.on('error', () => {
      if (!usingExternal) return;
      failures += 1;
      if (instance.isStyleLoaded() && failures < 3) return;
      usingExternal = false;
      instance.setStyle(localMap(layer));
      setError(
        'La cartografía externa no está disponible. Se muestran los límites locales.',
      );
    });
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
    return () => {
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
          [east, limitLat(north)],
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
      button.setAttribute(
        'aria-label',
        `${group.count} recuerdos en esta zona`,
      );
      if (group.coverId && !android) {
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
      <div
        className={compact ? styles.miniMap : styles.canvas}
        ref={container}
      />
    </>
  );
}
