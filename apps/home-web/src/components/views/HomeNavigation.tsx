import { applicationDetails } from '@photos/shared';
import { AppSwitcher } from '@photos/ui/AppSwitcher';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { SelectField } from '@photos/ui/SelectField';
import { useAppearance } from '@photos/ui/useAppearance';
import { NavigationGroup, WorkspaceRail } from '@photos/ui/WorkspaceNav';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, message } from '../../client';
import { PrivacyToggle } from '../../FinancialPrivacy';
import { contextEvent } from '../../utils/homePresentation';

import type { ApplicationId } from '@photos/shared';
import {
  helpTopics,
  navigationGroups,
  sections,
} from '../../routes/navigation';
export function HomeNavigation({
  allowed,
  applications,
  current,
  admin,
  sectionUrl,
  togglePrivacy,
}: {
  allowed?: boolean;
  applications: ApplicationId[];
  current: string;
  admin?: boolean;
  sectionUrl: (view: string) => string;
  togglePrivacy: () => void;
}) {
  const [theme, setTheme] = useAppearance();
  const navSections = sections.filter(([key]) => key !== 'settings' || admin);
  const mobilePrimary = ['start', 'meals', 'shopping', 'money'];
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  async function logout() {
    if (leaving) return;
    setLeaving(true);
    setLogoutError('');
    try {
      await api.logout();
      // Other open Home, Documents or Photos tabs reload and leave the session too.
      localStorage.setItem(contextEvent, String(Date.now()));
      window.location.replace('/auth/');
    } catch (failure) {
      setLogoutError(message(failure));
      setLeaving(false);
    }
  }
  return (
    <>
      <header className="home-header">
        <Link className="home-brand" to="/">
          <Icon name="home" /> <strong>Home</strong>
        </Link>
        <div className="home-actions">
          <AppSwitcher
            current="home"
            destinations={applications.map((id) => ({
              id,
              ...applicationDetails[id],
            }))}
          />
          {allowed && <PrivacyToggle onToggle={togglePrivacy} />}
          {allowed && (
            <span id="home-privacy-help" hidden>
              Oculta importes y gráficos en todo Home. Los formularios de
              edición y las descargas conservan los valores necesarios.
            </span>
          )}
          <a
            className="home-header-link"
            aria-label="Ayuda"
            title="Ayuda"
            href={
              helpTopics[current]
                ? `/auth/help/home#${helpTopics[current]}`
                : '/auth/help?section=home'
            }
          >
            <Icon name="help" />
          </a>
          <details
            className="home-account-menu"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}
          >
            <summary aria-label="Opciones de cuenta" title="Opciones de cuenta">
              <Icon name="person" />
            </summary>
            <div>
              <a href="/auth/?view=profile&return=home">Mi cuenta</a>
              <SelectField
                label="Apariencia"
                value={theme}
                onChange={(event) => setTheme(event.currentTarget.value)}
              >
                <option value="system">Sistema</option>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </SelectField>
              <Button
                variant="secondary"
                disabled={leaving}
                onClick={() => void logout()}
              >
                {leaving ? 'Cerrando sesión…' : 'Cerrar sesión'}
              </Button>
              {logoutError && <Feedback error>{logoutError}</Feedback>}
            </div>
          </details>
        </div>
      </header>
      {allowed && (
        <>
          <div className="home-rail">
            <WorkspaceRail label="Home">
              {navigationGroups.map(([title, keys]) => (
                <NavigationGroup label={title} key={title}>
                  {navSections
                    .filter(([key]) => keys.includes(key))
                    .map(([key, label, icon]) => (
                      <Link
                        aria-current={key === current ? 'page' : undefined}
                        key={key}
                        to={sectionUrl(key)}
                      >
                        <Icon name={icon} />
                        {label}
                      </Link>
                    ))}
                </NavigationGroup>
              ))}
            </WorkspaceRail>
          </div>
          <nav className="home-mobile-nav" aria-label="Home móvil">
            {navSections
              .filter(([key]) => mobilePrimary.includes(key))
              .map(([key, label, icon]) => (
                <Link
                  key={key}
                  to={sectionUrl(key)}
                  aria-current={key === current ? 'page' : undefined}
                >
                  <Icon name={icon} />
                  {key === 'money' ? 'Finanzas' : label}
                </Link>
              ))}
            <details
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary>
                <Icon name="more" />
                Más
              </summary>
              <div className="home-mobile-options">
                {navSections
                  .filter(([key]) => !mobilePrimary.includes(key))
                  .map(([key, label, icon]) => (
                    <Link
                      key={key}
                      to={sectionUrl(key)}
                      aria-current={key === current ? 'page' : undefined}
                      onClick={(event) => {
                        const menu = event.currentTarget.closest('details');
                        if (menu) menu.open = false;
                      }}
                    >
                      <Icon name={icon} />
                      {label}
                    </Link>
                  ))}
              </div>
            </details>
          </nav>
        </>
      )}
    </>
  );
}
