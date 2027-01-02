import {
  billFrequencies,
  homeCurrencies,
  ingredientUnits,
} from '@photos/shared';
import { countryNames } from '../../client';

const unitNames: Record<string, string> = {
  g: 'Gramos (g)',
  kg: 'Kilogramos (kg)',
  ml: 'Mililitros (ml)',
  l: 'Litros (l)',
};
export const storeSections = [
  'Frutas y verduras',
  'Carnes y pescados',
  'Huevos y lácteos',
  'Despensa',
  'Panadería',
  'Bebidas',
  'Congelados',
  'Limpieza',
  'Higiene personal',
  'Otros',
];
type FieldType =
  | 'text'
  | 'notes'
  | 'date'
  | 'month'
  | 'number'
  | 'amount'
  | 'opening'
  | 'account'
  | 'check'
  | 'choice'
  | 'link'
  | 'ingredients'
  | 'reference'
  | 'quantity'
  | 'tags';
export type Field = {
  key: string;
  label: string;
  type?: FieldType;
  optional?: boolean;
  group?: Group;
  choices?: Record<string, string>;
  reference?: 'photos' | 'documents';
  initial?: string;
};
const field = (
  key: string,
  label: string,
  type: FieldType = 'text',
  optional = false,
): Field => ({ key, label, type, optional });
const choice = (
  key: string,
  label: string,
  choices: Record<string, string>,
  optional = false,
): Field => ({ key, label, type: 'choice', choices, optional });
const relation = (
  key: string,
  label: string,
  group: Group,
  optional = false,
): Field => ({ key, label, type: 'link', group, optional });
const reference = (
  key: string,
  label: string,
  application: 'photos' | 'documents',
): Field => ({
  key,
  label,
  type: 'reference',
  reference: application,
  optional: true,
});
export type Group =
  | 'recipes'
  | 'meals'
  | 'shopping_lists'
  | 'shopping_items'
  | 'categories'
  | 'movements'
  | 'bills'
  | 'budgets'
  | 'goals'
  | 'contributions'
  | 'events'
  | 'accounts'
  | 'transfers'
  | 'debts'
  | 'debt_payments';
/** Moments of the day in their natural order; the order drives every meal list. */
export const mealSlots = {
  breakfast: 'Desayuno',
  midmorning: 'Media mañana',
  lunch: 'Almuerzo',
  snack: 'Merienda / Algo',
  dinner: 'Cena',
  late_snack: 'Tentempié nocturno',
  other: 'Otro',
};
export const labels: Record<Group, string> = {
  recipes: 'Recetas',
  meals: 'Comidas',
  shopping_lists: 'Listas',
  shopping_items: 'Productos',
  categories: 'Categorías',
  movements: 'Movimientos',
  bills: 'Facturas',
  budgets: 'Presupuestos',
  goals: 'Metas',
  contributions: 'Aportaciones',
  events: 'Eventos',
  accounts: 'Cuentas',
  transfers: 'Transferencias',
  debts: 'Deudas',
  debt_payments: 'Pagos de deuda',
};
/** Dialog titles that say what the form does: [create, edit]. */
export const formTitles: Record<Group, [string, string]> = {
  recipes: ['Nueva receta', 'Editar receta'],
  meals: ['Planificar comida', 'Editar comida'],
  shopping_lists: ['Nueva lista de compras', 'Cambiar nombre de la lista'],
  shopping_items: ['Añadir producto', 'Editar producto'],
  categories: ['Nueva categoría', 'Editar categoría'],
  movements: ['Registrar gasto o ingreso', 'Editar movimiento'],
  bills: ['Nueva factura', 'Editar factura'],
  budgets: ['Nuevo presupuesto', 'Editar presupuesto'],
  goals: ['Nueva meta', 'Editar meta'],
  contributions: ['Registrar aportación', 'Editar aportación'],
  events: ['Nuevo evento', 'Editar evento'],
  accounts: ['Nueva cuenta', 'Editar cuenta'],
  transfers: ['Transferir entre cuentas', 'Transferir entre cuentas'],
  debts: ['Nueva deuda', 'Editar deuda'],
  debt_payments: ['Registrar pago de deuda', 'Editar pago de deuda'],
};
const date = () => field('day', 'Fecha', 'date');
const notes = () => field('notes', 'Notas', 'notes', true);
const category = (optional = true) =>
  relation('category_id', 'Categoría', 'categories', optional);
const amount = () => field('amount', 'Importe', 'amount');
const docs = () =>
  reference('document_id', 'Documento relacionado', 'documents');
const context = [
  choice(
    'currency',
    'Moneda',
    Object.fromEntries(homeCurrencies.map((code) => [code, code])),
  ),
  choice('country', 'País', countryNames),
];
export const fields: Record<Group, Field[]> = {
  recipes: [
    field('name', 'Nombre'),
    field('description', 'Descripción', 'notes', true),
    field('servings', 'Raciones', 'number'),
    field('minutes', 'Minutos de preparación', 'number', true),
    field('category', 'Categoría', 'text', true),
    field('tags', 'Etiquetas', 'tags', true),
    field('ingredients', 'Ingredientes', 'ingredients'),
    field('steps', 'Pasos', 'notes', true),
    notes(),
    reference('picture_id', 'Imagen de Photos', 'photos'),
    field('favorite', 'Favorita', 'check'),
  ],
  meals: [
    date(),
    choice('slot', 'Momento', mealSlots),
    field('slot_label', '¿Qué momento?', 'text', true),
    relation('recipe_id', 'Receta', 'recipes', true),
    field('title', '¿Qué vamos a comer?', 'text', true),
    field('servings', 'Raciones', 'number'),
    notes(),
    field('favorite', 'Favorita', 'check'),
  ],
  shopping_lists: [field('name', 'Nombre de la lista')],
  shopping_items: [
    relation('list_id', 'Lista', 'shopping_lists'),
    field('name', 'Producto'),
    field('quantity', 'Cantidad', 'quantity', true),
    choice(
      'unit',
      'Unidad',
      Object.fromEntries(
        ingredientUnits.map((unit) => [
          unit,
          unitNames[unit] ?? unit.charAt(0).toUpperCase() + unit.slice(1),
        ]),
      ),
      true,
    ),
    field('category', 'Sección', 'text', true),
    field('bought', 'Comprado', 'check'),
  ],
  categories: [field('name', 'Nombre')],
  movements: [
    choice('kind', 'Tipo', { expense: 'Gasto', income: 'Ingreso' }),
    field('description', 'Concepto'),
    date(),
    amount(),
    ...context,
    field('account_id', 'Cuenta', 'account', true),
    category(),
    field('method', 'Método de pago', 'text', true),
    notes(),
    docs(),
  ],
  bills: [
    field('name', 'Nombre'),
    field('provider', 'Proveedor', 'text', true),
    category(),
    choice('amount_type', 'Tipo de importe', {
      variable: 'Variable',
      fixed: 'Fijo',
    }),
    field('expected_amount', 'Estimación para previsiones', 'amount', true),
    field('amount', 'Importe real facturado', 'amount', true),
    field('received', 'Fecha de recepción', 'date', true),
    field('reminder_days', 'Aviso previo (días)', 'number', true),
    ...context,
    field('period', 'Periodo facturado', 'text', true),
    field('issued', 'Emisión', 'date', true),
    field('due', 'Vencimiento', 'date'),
    choice('recurrence', 'Repetición', billFrequencies, true),
    notes(),
    docs(),
  ],
  budgets: [
    field('month', 'Mes', 'month'),
    category(false),
    amount(),
    ...context,
  ],
  goals: [
    field('name', 'Nombre'),
    field('description', 'Descripción', 'notes', true),
    field('target', 'Importe objetivo', 'amount'),
    ...context,
    field('due', 'Fecha objetivo', 'date', true),
    choice('status', 'Estado', {
      active: 'Activa',
      paused: 'Pausada',
      complete: 'Cumplida',
    }),
    choice('icon', 'Icono', {
      favorite: 'Favorito',
      calendar: 'Calendario',
      folder: 'Carpeta',
      tag: 'Etiqueta',
    }),
  ],
  contributions: [
    relation('goal_id', 'Meta', 'goals'),
    choice('kind', 'Operación', {
      deposit: 'Aportación',
      withdrawal: 'Retiro',
    }),
    amount(),
    date(),
    notes(),
  ],
  events: [field('title', 'Nombre'), date(), notes()],
  accounts: [
    field('name', 'Nombre'),
    choice('account_kind', 'Tipo de cuenta', {
      bank: 'Banco',
      cash: 'Efectivo',
      card: 'Tarjeta',
    }),
    ...context,
    field('opening_balance', 'Saldo inicial', 'opening'),
  ],
  debts: [
    field('name', 'Nombre'),
    field('creditor', 'Acreedor'),
    ...context,
    field('principal', 'Capital inicial', 'amount'),
    field('installment', 'Cuota prevista', 'amount', true),
    field('due', 'Próximo vencimiento', 'date', true),
    notes(),
    docs(),
  ],
  transfers: [],
  debt_payments: [],
};

export const fieldHelp: Record<string, string> = {
  unit: 'Por ejemplo, usa 0,5 kg o 500 g. Solo se suman medidas compatibles.',
  due: 'Fecha límite para pagar. El periodo facturado puede ser diferente.',
  country:
    'Elige el país al que corresponde la operación para encontrarla luego con el filtro.',
  currency:
    'Elige la moneda del importe original. Home muestra los totales de cada moneda por separado.',
  servings:
    'Indica para cuántas personas son las cantidades. Home ajusta los ingredientes si cambias las raciones al planificar.',
  tags: 'Separa las etiquetas con comas, por ejemplo: rápida, económica, sin horno.',
  minutes: 'Escribe el tiempo aproximado de preparación en minutos.',
  category:
    'Escribe una categoría para encontrar la receta más fácilmente, por ejemplo, Desayunos o Platos principales.',
  recipe_id:
    'Elige una receta guardada en Home. La comida toma su nombre y sus ingredientes se pueden añadir a la lista de compras.',
  slot_label: 'Opcional. Por ejemplo, Picnic o Antes del partido.',
  category_id:
    'Elige una categoría creada en Gastos e ingresos para agrupar operaciones del mismo tipo.',
  method: 'Selecciona el medio utilizado para el pago.',
  expected_amount:
    'Solo sirve para prever gastos. El pago requiere confirmar el importe real.',
  amount_type:
    'En el importe fijo se propone la misma cantidad cada vez. En el variable puedes dejarla sin definir.',
  reminder_days: 'Entre 0 y 365 días. Verás el aviso al consultar Home.',
  recurrence:
    'Home prepara los próximos vencimientos según la frecuencia elegida. No hace falta pagar uno para que aparezca el siguiente.',
  opening_balance:
    'Escribe el saldo que tenía la cuenta antes de empezar a registrarla en Home. Para una tarjeta con deuda puedes usar un importe negativo.',
  installment:
    'Indica el importe de la próxima cuota acordada con el acreedor, si lo conoces.',
};
