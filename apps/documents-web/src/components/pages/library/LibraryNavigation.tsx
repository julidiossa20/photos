import type { DocumentFolder } from '@photos/shared';
import { Icon, type IconName } from '@photos/ui/Icon';
import { NavigationGroup } from '@photos/ui/WorkspaceNav';
import { Link } from 'react-router-dom';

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
export function LibraryNavigation({
  folders,
  ancestors,
  current,
  view,
  admin,
}: {
  folders: DocumentFolder[];
  ancestors: DocumentFolder[];
  current: string;
  view: string;
  admin: boolean;
}) {
  const expandedFolders = new Set(ancestors.map(({ id }) => id));
  function folderLinks(parent: string | null, depth = 0) {
    return folders
      .filter((folder) => (folder.parentId ?? null) === parent)
      .map((folder) => (
        <li key={folder.id}>
          <Link
            to={`/?folder=${folder.id}`}
            aria-current={
              folder.id === current && view === 'library' ? 'page' : undefined
            }
          >
            <Icon name="folder" /> <span>{folder.name}</span>
          </Link>
          {depth < 11 && expandedFolders.has(folder.id) && (
            <ul>{folderLinks(folder.id, depth + 1)}</ul>
          )}
        </li>
      ));
  }
  return (
    <nav className="documents-sidebar" aria-label="Biblioteca documental">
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
              aria-current={
                key === view && (key !== 'library' || !current)
                  ? 'page'
                  : undefined
              }
              key={key}
            >
              <Icon name={icon} />
              {title}
            </Link>
          ))}
      </NavigationGroup>
      {folders.length > 0 && (
        <div className="documents-folder-nav">
          <NavigationGroup label="Carpetas">
            <ul>{folderLinks(null)}</ul>
          </NavigationGroup>
        </div>
      )}
      <NavigationGroup label="Recursos">
        <a href="/auth/help?section=documents">
          <Icon name="help" />
          Ayuda de Documents
        </a>
      </NavigationGroup>
    </nav>
  );
}
