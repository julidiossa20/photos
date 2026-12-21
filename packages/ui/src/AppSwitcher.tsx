import styles from './AppSwitcher.module.css';
import { Icon } from './Icon';

export function AppSwitcher({
  current,
  destinations,
}: {
  current: string;
  destinations: readonly { id: string; label: string; href: string }[];
}) {
  return (
    <details
      className={styles.switcher}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}
    >
      <summary aria-label="Cambiar aplicación" title="Cambiar aplicación">
        <Icon name="albums" />
      </summary>
      <nav aria-label="Aplicaciones">
        {destinations.map(({ id, href, label }) => (
          <a
            key={id}
            href={href}
            aria-current={current === id ? 'page' : undefined}
          >
            {label}
          </a>
        ))}
        <a href="/auth/">Mi espacio familiar</a>
      </nav>
    </details>
  );
}
