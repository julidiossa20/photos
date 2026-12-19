import { android } from '../../../services/api';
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
  const path = `/help/${article}${section ? `#${section}` : ''}`;
  const label = `Ayuda sobre ${topic}`;
  return (
    <ButtonLink
      variant="subtle"
      to={android ? path : `/auth${path}`}
      reloadDocument={!android}
      aria-label={label}
    >
      <Icon name="help" /> Ayuda
    </ButtonLink>
  );
}
