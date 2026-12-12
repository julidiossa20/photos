import { expect, it } from 'vitest';
import { recognizeLocalPlace } from '../src/modules/media/local-geocoder.js';

it('reconoce ciudades cercanas sin indicar un municipio ni una dirección', () => {
  for (const [latitude, longitude, country, name] of [
    [6.25, -75.57, 'Colombia', 'Cerca de Medellín'],
    [40.416, -3.703, 'España', 'Cerca de Madrid'],
    [48.857, 2.351, 'Francia', 'Cerca de París'],
  ] as const) {
    expect(recognizeLocalPlace(latitude, longitude)).toMatchObject({
      country,
      name,
      precision: 'nearby-city',
      municipality: null,
      street: null,
    });
  }
});

it('devuelve solo el país en una zona alejada y omite resultados en alta mar', () => {
  expect(recognizeLocalPlace(3.2, -72.8)).toMatchObject({
    name: 'Colombia',
    precision: 'country',
    municipality: null,
  });
  expect(recognizeLocalPlace(0, 0)).toBeNull();
});
