import type { ApplicationId } from '@photos/shared';
import { Icon, type IconName } from '@photos/ui/Icon';
import {
  type ModuleId,
  moduleLabels,
  moduleOrder,
  modulePaths,
} from '../modules';
import styles from './native.module.css';

const icons: Record<ModuleId, IconName> = {
  photos: 'photos',
  documents: 'document',
  home: 'home',
  settings: 'settings',
};

/** Returns the modules shown in the switcher, in a stable order. */
export function visibleModules(
  applications: readonly ApplicationId[] | undefined,
): ModuleId[] {
  const allowed = applications ?? ['photos'];
  return [...moduleOrder.filter((id) => allowed.includes(id)), 'settings'];
}

/**
 * Bottom switcher between the modules bundled in the Android app. Modules are
 * separate pages on the same origin, so plain links keep history and the back
 * button working without an external browser.
 */
export function ModuleNav({
  current,
  applications,
}: {
  current: ModuleId;
  applications?: readonly ApplicationId[];
}) {
  return (
    <nav className={styles.moduleNav} aria-label="Aplicaciones">
      {visibleModules(applications).map((id) => (
        <a
          key={id}
          href={modulePaths[id]}
          aria-current={id === current ? 'page' : undefined}
        >
          <Icon name={icons[id]} />
          {moduleLabels[id]}
        </a>
      ))}
    </nav>
  );
}
