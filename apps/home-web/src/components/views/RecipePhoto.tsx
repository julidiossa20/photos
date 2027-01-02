import { isNative } from '@photos/native';
import { useBlobUrl } from '@photos/native/panels';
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
  alt = '',
}: {
  recipe: Item;
  className?: string;
  placeholder?: boolean;
  alt?: string;
}) {
  const source =
    recipe.has_image === true
      ? api.homeRecipeImageUrl(recipe.id)
      : typeof recipe.picture_id === 'string'
        ? api.mediaUrl(recipe.picture_id, 'thumbnail')
        : undefined;
  // Android has no session cookie for <img>: the photo is read with Bearer.
  const native = isNative() && source ? source : undefined;
  const blob = useBlobUrl(native, (signal) =>
    recipe.has_image === true
      ? api.homeRecipeImageBlob(recipe.id, signal)
      : api.getDerivative(String(recipe.picture_id), 'thumbnail', signal),
  );
  const shown = native ? blob.url : source;
  if (shown)
    return (
      <img
        className={className}
        src={shown}
        alt={alt}
        width={480}
        height={360}
        loading="lazy"
        decoding="async"
      />
    );
  return placeholder || blob.loading ? (
    <span className={`${className} home-recipe-placeholder`} aria-hidden="true">
      <Icon name="photos" />
    </span>
  ) : null;
}
