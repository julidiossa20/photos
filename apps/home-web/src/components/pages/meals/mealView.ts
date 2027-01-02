import { isMealView, type MealView } from '../../../utils/periods';

const storageKey = (identity: string) => `home-meal-view:${identity}`;

/** Last meal view chosen by this account, or the week by default. */
export function readMealView(identity: string | undefined): MealView {
  if (!identity) return 'week';
  try {
    const saved = localStorage.getItem(storageKey(identity));
    return isMealView(saved) ? saved : 'week';
  } catch {
    return 'week';
  }
}

export function saveMealView(identity: string | undefined, view: MealView) {
  if (!identity) return;
  try {
    localStorage.setItem(storageKey(identity), view);
  } catch {
    // The URL keeps the view for this visit.
  }
}
