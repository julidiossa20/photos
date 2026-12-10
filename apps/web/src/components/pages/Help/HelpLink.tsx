import { ButtonLink } from '../../core/Button';
import { Icon } from '../../core/Icon';
import type { HelpArticleId } from './helpTypes';

export function HelpLink({
  article,
  section,
  topic,
}: {
  article: HelpArticleId;
  section?: string;
  topic: string;
}) {
  return (
    <ButtonLink
      variant="subtle"
      to={`/help/${article}${section ? `#${section}` : ''}`}
      aria-label={`Ayuda sobre ${topic}`}
    >
      <Icon name="help" /> Ayuda
    </ButtonLink>
  );
}
