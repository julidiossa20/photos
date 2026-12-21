export const homeCurrencies = [
  'COP',
  'EUR',
  'USD',
  'MXN',
  'ARS',
  'CLP',
  'PEN',
  'GBP',
] as const;
export const homeCountries = ['CO', 'ES', 'OTHER'] as const;
export type HomeCurrency = (typeof homeCurrencies)[number];
export type HomeCountry = (typeof homeCountries)[number];

export function homeCountryFor(currency: string): HomeCountry {
  if (currency === 'COP') return 'CO';
  if (currency === 'EUR') return 'ES';
  return 'OTHER';
}
