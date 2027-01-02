export const ingredientUnits = [
  'g',
  'kg',
  'ml',
  'l',
  'unidad',
  'cucharada',
  'cucharadita',
  'taza',
  'pizca',
  'diente',
  'rama',
] as const;

export const shoppingUnits = [
  ...['g', 'gramo', 'gramos'].map((source) => ({
    source,
    unit: 'g',
    factor: 1,
  })),
  ...['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].map((source) => ({
    source,
    unit: 'g',
    factor: 1000,
  })),
  ...['ml', 'mililitro', 'mililitros'].map((source) => ({
    source,
    unit: 'ml',
    factor: 1,
  })),
  ...['l', 'litro', 'litros'].map((source) => ({
    source,
    unit: 'ml',
    factor: 1000,
  })),
  ...[
    'unidad',
    'unidades',
    'cucharada',
    'cucharadita',
    'taza',
    'pizca',
    'diente',
    'rama',
  ].map((source) => ({
    source,
    unit: source === 'unidades' ? 'unidad' : source,
    factor: 1,
  })),
  ...[
    ['cucharadas', 'cucharada'],
    ['cucharaditas', 'cucharadita'],
    ['tazas', 'taza'],
    ['pizcas', 'pizca'],
    ['dientes', 'diente'],
    ['ramas', 'rama'],
  ].map(([source, unit]) => ({ source, unit, factor: 1 })),
];

export function ingredientQuantity(input: string): string | null {
  const text = input
    .trim()
    .replace(',', '.')
    .replace(
      /[½⅓⅔¼¾⅛⅜⅝⅞]/g,
      (symbol) =>
        ` ${({ '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' } as Record<string, string>)[symbol]}`,
    )
    .trim();
  if (!text || /^al gusto$/i.test(text)) return null;
  if (/^\d{1,9}(?:\.\d{1,3})?$/.test(text)) return String(Number(text));
  const fraction = /^(?:(\d{1,9})\s+)?(\d{1,6})\s*\/\s*(\d{1,6})$/.exec(text);
  if (fraction) {
    const denominator = Number(fraction[3]);
    if (denominator) {
      const value =
        Number(fraction[1] ?? 0) + Number(fraction[2]) / denominator;
      if (value < 1e9) return String(Number(value.toFixed(3)));
    }
  }
  throw new Error(
    'Introduce un número, una fracción como 1/2 o deja la cantidad vacía si es al gusto.',
  );
}

export function scaleIngredient(quantity: string, from: number, to: number) {
  const [whole = '0', fraction = ''] = quantity.split('.');
  const amount = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
  const scaled =
    (amount * BigInt(to) + BigInt(Math.floor(from / 2))) / BigInt(from);
  const decimals = (scaled % 1000n)
    .toString()
    .padStart(3, '0')
    .replace(/0+$/, '');
  return `${scaled / 1000n}${decimals ? `,${decimals}` : ''}`;
}
