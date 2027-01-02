import { billMonths, recipeImageSchema } from '@photos/shared';
import { z } from 'zod';
import { financeRecords, moneyContext } from './finance.js';

export const uuid = z.uuid();
export const title = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(8000).default('');
export const word = z.string().trim().max(160).default('');
export const day = z.iso.date();
const dateOrNone = day.nullable().default(null);
export const link = uuid.nullable().optional();
const parent = uuid.nullable().default(null);
const count = z.number().int().min(1).max(1000);
const amount = z.string().regex(/^[1-9]\d{0,14}$/);
export const quantity = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/);
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const ingredient = z.strictObject({
  name: title,
  quantity: quantity.nullable().default(null),
  unit: word,
  category: word,
});
export const screens = {
  recipes: z.strictObject({
    name: title,
    description: notes,
    servings: count,
    minutes: z.number().int().min(0).max(1440).nullable().default(null),
    category: word,
    tags: z.array(title).max(20).default([]),
    steps: notes,
    notes,
    ingredients: z.array(ingredient).max(100).default([]),
    picture_id: link,
    image: recipeImageSchema.nullable().optional(),
    favorite: z.boolean().default(false),
  }),
  meals: z.strictObject({
    title: z.string().trim().max(160).default(''),
    day,
    slot: z.enum([
      'breakfast',
      'midmorning',
      'lunch',
      'snack',
      'dinner',
      'late_snack',
      'other',
    ]),
    slot_label: z.string().trim().max(60).default(''),
    recipe_id: parent,
    servings: count,
    notes,
    favorite: z.boolean().default(false),
  }),
  shopping_lists: z.strictObject({ name: title }),
  shopping_items: z.strictObject({
    list_id: uuid,
    name: title,
    quantity: quantity.nullable().default(null),
    unit: word,
    category: word,
    bought: z.boolean().default(false),
  }),
  categories: z.strictObject({ name: title }),
  movements: z.strictObject({
    ...moneyContext,
    account_id: link,
    kind: z.enum(['income', 'expense']),
    day,
    amount,
    category_id: parent,
    description: title,
    method: word,
    notes,
    document_id: link,
  }),
  bills: z.strictObject({
    ...moneyContext,
    name: title,
    category_id: parent,
    provider: word,
    amount: amount.nullable().default(null),
    expected_amount: amount.nullable().default(null),
    amount_type: z.enum(['fixed', 'variable']).default('variable'),
    reminder_days: z.number().int().min(0).max(365).nullable().default(null),
    received: dateOrNone,

    period: word,
    issued: dateOrNone,
    due: day,
    notes,
    document_id: link,
    recurrence: z.literal(billMonths).nullable().default(null),
  }),
  budgets: z.strictObject({
    month,
    category_id: uuid,
    amount,
    ...moneyContext,
  }),
  goals: z.strictObject({
    ...moneyContext,
    name: title,
    description: notes,
    target: amount,
    due: dateOrNone,
    status: z.enum(['active', 'complete', 'paused']),
    icon: z.enum(['favorite', 'calendar', 'folder', 'tag']).default('favorite'),
  }),
  contributions: z.strictObject({
    goal_id: uuid,
    amount,
    day,
    notes,
    kind: z.enum(['deposit', 'withdrawal']).default('deposit'),
  }),
  events: z.strictObject({ title, day, notes }),
  ...financeRecords,
  transfers: z.strictObject({}),
  debt_payments: z.strictObject({}),
} as const;
export type Screen = keyof typeof screens;
const names = Object.keys(screens) as Screen[];
export const collection = z.enum(names as [Screen, ...Screen[]]);
export const views = {
  start: [
    'meals',
    'recipes',
    'bills',
    'shopping_items',
    'goals',
    'budgets',
    'events',
  ],
  meals: ['meals', 'recipes'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  bills: ['bills', 'categories'],
  budgets: ['budgets', 'categories'],
  goals: ['goals', 'contributions'],
  calendar: ['meals', 'bills', 'goals', 'events', 'debts'],
  accounts: ['accounts', 'transfers'],
  debts: ['debts'],
  settings: [],
} satisfies Record<string, Screen[]>;
export const contextGroups: Screen[] = [
  'movements',
  'bills',
  'budgets',
  'goals',
  'accounts',
  'debts',
];
export const contextualFinance: Screen[] = [
  'movements',
  'bills',
  'budgets',
  'goals',
  'debts',
];
