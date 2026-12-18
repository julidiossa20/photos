import earthPlaces from './natural-earth-places.json' with { type: 'json' };

type EarthPlace = [
  name: string,
  alias: string,
  region: string,
  longitude: number,
  latitude: number,
  zoom: number,
];

export const naturalEarthPlaces = earthPlaces as EarthPlace[];
