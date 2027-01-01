import { Icon } from '@photos/ui/Icon';
import { api, type Item } from '../../client';

/**
 * Recipe photo from Home or Photos. With `placeholder`, recipes without a
 * photo show a neutral tile so cards keep the same proportions.
 */
export function RecipeImage({
  recipe,
  className = 'home-recipe-image',
  placeholder = false,
}: {
  recipe: Item;
  className?: string;
  placeholder?: boolean;
}) {
  const source =
    recipe.has_image === true
      ? api.homeRecipeImageUrl(recipe.id)
      : typeof recipe.picture_id === 'string'
        ? api.mediaUrl(recipe.picture_id, 'thumbnail')
        : undefined;
  if (source)
    return (
      <img
        className={className}
        src={source}
        alt=""
        width={480}
        height={360}
        loading="lazy"
        decoding="async"
      />
    );
  return placeholder ? (
    <span className={`${className} home-recipe-placeholder`} aria-hidden="true">
      <Icon name="photos" />
    </span>
  ) : null;
}
