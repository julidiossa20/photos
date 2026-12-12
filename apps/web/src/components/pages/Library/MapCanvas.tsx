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
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { localMap, type MapLayer, mapResource, vectorMap } from './map-style';
import styles from './PlacesPage.module.css';
import { placeMarker } from './place-marker';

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
  activeArea,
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
  activeArea?: string;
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
  const markers = useRef<Marker[]>([]);
  const selection = useRef(activeArea);
  const firstLayer = useRef(layer);
  const camera = useRef(initial);
  const callbacks = useRef({ onView, onPick, onPin });
  useEffect(() => {
    callbacks.current = { onView, onPick, onPin };
  }, [onView, onPick, onPin]);

  useEffect(() => {
    selection.current = activeArea;
    for (const marker of markers.current) {
      const button = marker.getElement();
      if (button.dataset.cluster === 'true')
        button.setAttribute(
          'aria-pressed',
          String(button.dataset.area === activeArea),
        );
    }
  }, [activeArea]);

  useEffect(() => {
    if (!container.current) return;
    let instance: InteractiveMap;
    try {
      instance = new InteractiveMap({
        container: container.current,
        style: localMap(firstLayer.current),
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
  }, [compact]);

  useEffect(() => {
    if (!map) return;
    let request: AbortController | undefined;
    setDetailError(undefined);
    const resourceError = () => setDetailError('partial');
    const basic = localMap(layer);
    if (!external && map.getStyle()?.name !== basic.name)
      map.setStyle(basic, { diff: false });
    if (external) {
      retryMap.current = () => {
        request?.abort();
        const active = new AbortController();
        request = active;
        map.off('error', resourceError);
        setDetailError(undefined);
        void vectorMap(layer, active.signal).then(
          (style) => {
            if (active.signal.aborted) return;
            map.on('error', resourceError);
            map.setStyle(style, { diff: false });
          },
          () => {
            if (active.signal.aborted) return;
            if (
              !map.getStyle()?.sources.openmaptiles &&
              map.getStyle()?.name !== basic.name
            )
              map.setStyle(basic, { diff: false });
            setDetailError('unavailable');
          },
        );
      };
      retryMap.current();
    }
    return () => {
      request?.abort();
      map.off('error', resourceError);
      retryMap.current = undefined;
    };
  }, [map, external, layer]);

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
    const rendered = (groups ?? []).map((group) => {
      const button = placeMarker(group);
      if (group.count > 1)
        button.setAttribute(
          'aria-pressed',
          String(group.area === selection.current),
        );
      button.addEventListener('click', () => callbacks.current.onPick?.(group));
      return new Marker({ element: button })
        .setLngLat([group.longitude, limitLat(group.latitude)])
        .addTo(map);
    });
    markers.current = rendered;
    return () => {
      for (const marker of rendered) marker.remove();
      markers.current = [];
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
              : 'No se pudo actualizar el mapa detallado.'}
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
