// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { placeMarker } from './place-marker';

const group = {
  area: '0,0,1,1',
  latitude: 0.123456789,
  longitude: 0.654321987,
  count: 3,
  sampleId: 'individuo',
  coverId: 'portada',
};

it('muestra la miniatura autorizada y el contador de cada grupo', () => {
  const marker = placeMarker(group);
  expect(marker.dataset.cluster).toBe('true');
  expect(marker.getAttribute('aria-label')).toContain('Grupo de 3');
  expect(marker.textContent).toContain('3');
  const image = marker.querySelector('img');
  expect(image?.getAttribute('src')).toBe(
    '/api/v1/media/portada/derivatives/thumbnail',
  );
  image?.dispatchEvent(new Event('error'));
  expect(marker.querySelector('img')).toBeNull();
  expect(marker.textContent).toContain('▧');
});

it('distingue un recuerdo individual del centro de una agrupación', () => {
  const marker = placeMarker({ ...group, count: 1 });
  expect(marker.dataset.cluster).toBe('false');
  expect(marker.getAttribute('aria-label')).toBe(
    'Abrir recuerdo en este punto',
  );
  expect(marker.querySelector('img')).not.toBeNull();
  expect(marker.textContent).not.toContain('1');
});
