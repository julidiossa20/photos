import type { DocumentFolder } from '@photos/shared';
import { Icon, type IconName } from '@photos/ui/Icon';
import { NavigationGroup } from '@photos/ui/WorkspaceNav';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  readFolderShortcuts,
  readPreferences,
  savePreferences,
} from './preferences';

export const navigation = [
  ['library', 'Documentos', 'folder'],
  ['organize', 'Organizar', 'inbox'],
  ['recent', 'Recientes', 'clock'],
  ['favorites', 'Favoritos', 'favorite'],
  ['expiring', 'Vencimientos', 'clock'],
  ['archive', 'Archivo', 'archive'],
  ['trash', 'Papelera', 'trash'],
  ['contributions', 'Mis aportaciones', 'upload'],
  ['review', 'Aportaciones pendientes', 'check'],
  ['removals', 'Solicitudes de eliminación', 'trash'],
] satisfies [string, string, IconName][];

function FolderLink({
  folder,
  active,
}: {
  folder: DocumentFolder;
  active: boolean;
}) {
  return (
    <Link
      to={`/?folder=${folder.id}`}
      title={folder.name}
      aria-current={active ? 'page' : undefined}
    >
      <Icon name="folder" /> <span>{folder.name}</span>
    </Link>
  );
}

export function LibraryNavigation({
  folders,
  ancestors,
  current,
  view,
  admin,
  shortcuts = readFolderShortcuts(),
}: {
  folders: DocumentFolder[];
  ancestors: DocumentFolder[];
  current: string;
  view: string;
  admin: boolean;
  shortcuts?: { favorites: string[]; recent: string[] };
}) {
  const [collapsed, setCollapsed] = useState(
    () => readPreferences().sidebar === 'closed',
  );
  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    savePreferences({
      ...readPreferences(),
      sidebar: next ? 'closed' : 'open',
    });
  }
  // Folders on the open path start expanded; the member can fold any branch.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const onPath = new Set(ancestors.map(({ id }) => id));
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const activeFolder = (id: string) => id === current && view === 'library';
  function tree(parent: string | null, depth = 0) {
    return folders
      .filter((folder) => (folder.parentId ?? null) === parent)
      .map((folder) => {
        const nested = folders.some(({ parentId }) => parentId === folder.id);
        const open = toggled[folder.id] ?? onPath.has(folder.id);
        return (
          <li key={folder.id}>
            <span className="documents-tree-row">
              {nested ? (
                <button
                  type="button"
                  className="documents-tree-toggle"
                  aria-expanded={open}
                  aria-label={`${open ? 'Ocultar' : 'Mostrar'} subcarpetas de ${folder.name}`}
                  onClick={() =>
                    setToggled((value) => ({ ...value, [folder.id]: !open }))
                  }
                >
                  <Icon name={open ? 'down' : 'next'} />
                </button>
              ) : (
                <span className="documents-tree-toggle" aria-hidden="true" />
              )}
              <FolderLink folder={folder} active={activeFolder(folder.id)} />
            </span>
            {depth < 11 && nested && open && (
              <ul>{tree(folder.id, depth + 1)}</ul>
            )}
          </li>
        );
      });
  }
  const favorites = shortcuts.favorites.flatMap((id) => byId.get(id) ?? []);
  const recent = shortcuts.recent
    .filter((id) => !shortcuts.favorites.includes(id))
    .flatMap((id) => byId.get(id) ?? []);
  return (
    <nav
      className={`documents-sidebar${collapsed ? ' is-collapsed' : ''}`}
      aria-label="Biblioteca documental"
    >
      <button
        type="button"
        className="documents-sidebar-toggle"
        aria-expanded={!collapsed}
        title={collapsed ? 'Mostrar el panel' : 'Ocultar el panel'}
        onClick={toggleCollapsed}
      >
        <Icon name={collapsed ? 'next' : 'previous'} />
        <span className="documents-sidebar-text">
          {collapsed ? 'Mostrar el panel' : 'Ocultar el panel'}
        </span>
      </button>
      <NavigationGroup label="Documentos">
        {navigation
          .filter(([key]) =>
            admin
              ? key !== 'contributions'
              : !['trash', 'review', 'removals'].includes(key),
          )
          .map(([key, title, icon]) => (
            <Link
              to={
                key === 'library'
                  ? '/'
                  : key === 'organize'
                    ? '/organize'
                    : `/?view=${key}`
              }
              title={title}
              aria-current={
                key === view && (key !== 'library' || !current)
                  ? 'page'
                  : undefined
              }
              key={key}
            >
              <Icon name={icon} />
              <span className="documents-sidebar-text">{title}</span>
            </Link>
          ))}
      </NavigationGroup>
      {!collapsed && (favorites.length > 0 || recent.length > 0) && (
        <NavigationGroup label="Accesos rápidos">
          <ul className="documents-shortcuts">
            {favorites.map((folder) => (
              <li key={`favorite-${folder.id}`}>
                <Link
                  to={`/?folder=${folder.id}`}
                  title={`${folder.name} (carpeta favorita)`}
                >
                  <Icon name="favorite" /> <span>{folder.name}</span>
                </Link>
              </li>
            ))}
            {recent.map((folder) => (
              <li key={`recent-${folder.id}`}>
                <Link
                  to={`/?folder=${folder.id}`}
                  title={`${folder.name} (abierta recientemente)`}
                >
                  <Icon name="clock" /> <span>{folder.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </NavigationGroup>
      )}
      {!collapsed && folders.length > 0 && (
        <div className="documents-folder-nav">
          <NavigationGroup label="Carpetas">
            <ul className="documents-tree">{tree(null)}</ul>
          </NavigationGroup>
        </div>
      )}
      <NavigationGroup label="Recursos">
        <a href="/auth/help?section=documents" title="Ayuda de Documents">
          <Icon name="help" />
          <span className="documents-sidebar-text">Ayuda de Documents</span>
        </a>
      </NavigationGroup>
    </nav>
  );
}
