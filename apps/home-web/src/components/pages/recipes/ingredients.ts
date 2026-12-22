export type Ingredient = {
  name: string;
  quantity: string | null;
  unit: string;
  category: string;
};
export type IngredientDraft = Ingredient & { rowId: string };
