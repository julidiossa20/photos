import type { Item } from '../../client';
import type { Group } from '../../RecordForm';
import type { MealView } from '../../utils/periods';

export type DialogState =
  | { kind: 'edit'; group: Group; item?: Partial<Item> }
  | { kind: 'remove'; group: Group; item: Item }
  | { kind: 'pay'; item: Item }
  | { kind: 'reverse'; item: Item }
  | { kind: 'receipt'; item: Item; group?: 'bills' | 'movements' }
  | { kind: 'history'; group: Group; item: Item }
  | { kind: 'copy'; view: MealView; anchor: string }
  | { kind: 'generate'; list?: Item; view?: MealView; anchor?: string };
