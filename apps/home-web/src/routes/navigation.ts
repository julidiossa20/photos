import type { IconName } from '@photos/ui/Icon';
import type { Group } from '../RecordForm';

export const sections = [
  ['start', 'Inicio', 'home'],
  ['meals', 'Menús', 'calendar'],
  ['recipes', 'Recetas', 'archive'],
  ['shopping', 'Compras', 'check'],
  ['money', 'Gastos e ingresos', 'tag'],
  ['accounts', 'Cuentas', 'folder'],
  ['debts', 'Deudas', 'clock'],
  ['bills', 'Facturas', 'clock'],
  ['budgets', 'Presupuestos', 'settings'],
  ['goals', 'Metas', 'favorite'],
  ['calendar', 'Calendario', 'calendar'],
  ['settings', 'Configuración', 'settings'],
] as const satisfies readonly (readonly [string, string, IconName])[];
export const navigationGroups: readonly [string, readonly string[]][] = [
  ['Mi hogar', ['start', 'meals', 'recipes', 'shopping']],
  ['Finanzas', ['money', 'accounts', 'bills', 'debts', 'budgets', 'goals']],
  ['Organización', ['calendar', 'settings']],
];
export const groups: Record<string, Group[]> = {
  meals: ['meals'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  accounts: ['accounts', 'transfers'],
  debts: ['debts'],
  bills: ['bills'],
  budgets: ['budgets'],
  goals: ['goals', 'contributions'],
  calendar: ['events'],
};
export const helpTopics: Partial<Record<string, string>> = {
  meals: 'planificar-comidas',
  recipes: 'guardar-una-receta-y-su-foto',
  shopping: 'preparar-la-lista-de-compras',
  money: 'registrar-gastos-e-ingresos',
  accounts: 'gestionar-cuentas-y-transferencias',
  debts: 'registrar-y-corregir-pagos-de-deuda',
  budgets: 'organizar-presupuestos',
  bills: 'pagar-y-dar-seguimiento-a-facturas',
  goals: 'organizar-metas-y-eventos',
  calendar: 'organizar-metas-y-eventos',
};
