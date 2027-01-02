import { type Item, type Snapshot, today } from '../client';
import { type Group, recordName } from '../RecordForm';

import { mealName, smallDate, text } from './homePresentation';

export function selectHomeRecords({
  data,
  selectedList,
  recipeQuery,
  mealFavorites,
  moneyType,
  category,
  billState,
}: {
  data: Snapshot['data'] | undefined;
  selectedList?: Item;
  recipeQuery: string;
  mealFavorites: boolean;
  moneyType: string;
  category: string;
  billState: string;
}) {
  function display(group: Group) {
    const rows = data?.[group] ?? [];
    if (group === 'shopping_items')
      return rows
        .filter((item) => item.list_id === selectedList?.id)
        .sort(
          (a, b) =>
            Number(Boolean(a.bought)) - Number(Boolean(b.bought)) ||
            text(a.category).localeCompare(text(b.category), 'es') ||
            recordName(a).localeCompare(recordName(b), 'es'),
        );
    if (group === 'recipes')
      return rows.filter((item) =>
        [
          item.name,
          item.category,
          ...(Array.isArray(item.tags) ? item.tags : []),
        ].some((value) =>
          text(value)
            .toLocaleLowerCase()
            .includes(recipeQuery.toLocaleLowerCase()),
        ),
      );
    if (group === 'meals' && mealFavorites)
      return rows.filter((item) => item.favorite);
    if (group === 'movements')
      return rows.filter(
        (item) =>
          (!moneyType || item.kind === moneyType) &&
          (!category || item.category_id === category),
      );
    if (group === 'bills')
      return rows.filter(
        (item) =>
          billState === 'all' ||
          (billState === 'paid'
            ? item.paid
            : billState === 'overdue'
              ? !item.paid && smallDate(item.due) < today()
              : !item.paid),
      );
    return rows;
  }
  function cardName(group: Group, item: Item) {
    if (group === 'meals') return mealName(item, data?.recipes);
    if (group === 'transfers')
      return `Transferencia del ${smallDate(item.day)}`;
    if (group === 'budgets')
      return (
        (data?.categories.find((row) => row.id === item.category_id)
          ?.name as string) ?? 'Categoría'
      );
    if (group === 'contributions')
      return (
        (data?.goals.find((row) => row.id === item.goal_id)?.name as string) ??
        'Aportación'
      );
    return recordName(item);
  }
  return { display, cardName };
}
