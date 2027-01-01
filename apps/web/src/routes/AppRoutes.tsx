import { lazy, Suspense } from 'react';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useSearchParams,
} from 'react-router-dom';
import { Feedback } from '../components/core/Feedback';
import { LoginPage } from '../components/pages/Auth/LoginPage';
import { RegisterPage } from '../components/pages/Auth/RegisterPage';
import { LibraryPage } from '../components/pages/Library/LibraryPage';
import { NotFoundPage } from '../components/pages/NotFoundPage';
import { AuthLayout } from '../components/views/AuthLayout';
import { LibraryLayout } from '../components/views/LibraryLayout';
import { SiteLayout } from '../components/views/SiteLayout';
import { android } from '../services/api';
import { CentralSignIn } from './CentralSignIn';
import { LibraryAccess } from './LibraryAccess';
import { RequireSession } from './RequireSession';

function WebSignIn({ register = false }: { register?: boolean }) {
  const [query] = useSearchParams();
  return (
    <CentralSignIn
      register={register}
      returnTo={
        query.get('return') ??
        (query.get('app') === 'documents' ? '/documents/' : '/library')
      }
    />
  );
}

const LibraryManagement = lazy(() =>
  import('../components/pages/Library/LibraryManagement').then((module) => ({
    default: module.LibraryManagement,
  })),
);
const MediaViewerPage = lazy(() =>
  import('../components/pages/Library/MediaViewer').then((module) => ({
    default: module.MediaViewerPage,
  })),
);
const TagsPage = lazy(() =>
  import('../components/pages/Library/TagsPage').then((module) => ({
    default: module.TagsPage,
  })),
);
const HelpPage = lazy(() => import('../components/pages/Help/HelpPage'));
const AlbumsPage = lazy(() =>
  import('../components/pages/Library/AlbumsPage').then(({ AlbumsPage }) => ({
    default: AlbumsPage,
  })),
);
const ProfilePage = lazy(() =>
  import('../components/pages/ProfilePage').then(({ ProfilePage }) => ({
    default: ProfilePage,
  })),
);
const FamilyAccounts = lazy(() =>
  import('../components/pages/FamilyAccounts').then(({ FamilyAccounts }) => ({
    default: FamilyAccounts,
  })),
);
const FamilyLibraryPage = lazy(
  () => import('../components/pages/Library/FamilyLibraryPage'),
);
const StoragePage = lazy(
  () => import('../components/pages/Library/StoragePage'),
);
const PlacesPage = lazy(() => import('../components/pages/Library/PlacesPage'));
const Presentations = lazy(() =>
  import('../components/pages/Library/Presentations').then(
    ({ Presentations }) => ({ default: Presentations }),
  ),
);
const ReviewCenter = lazy(() =>
  import('../components/pages/Library/ReviewCenter').then(
    ({ ReviewCenter }) => ({
      default: ReviewCenter,
    }),
  ),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route element={<AuthLayout />}>
        <Route path="login" element={android ? <LoginPage /> : <WebSignIn />} />
        <Route
          path="register"
          element={android ? <RegisterPage /> : <WebSignIn register />}
        />
      </Route>
      <Route element={<RequireSession />}>
        <Route index element={<Navigate to="/library" replace />} />
        <Route element={<LibraryAccess />}>
          <Route element={<LibraryLayout />}>
            <Route
              path="dashboard"
              element={<Navigate to="/library" replace />}
            />
            <Route path="library" element={<LibraryPage />} />
            <Route
              path="library/control"
              element={
                <Suspense
                  fallback={<Feedback>Cargando Centro de control…</Feedback>}
                >
                  <FamilyAccounts />
                </Suspense>
              }
            />
            <Route
              path="library/manage"
              element={
                <Suspense fallback={<Feedback>Cargando…</Feedback>}>
                  <LibraryManagement />
                </Suspense>
              }
            />
            <Route
              path="library/moderation"
              element={
                <Suspense
                  fallback={<Feedback>Cargando revisión familiar…</Feedback>}
                >
                  <FamilyAccounts moderationOnly />
                </Suspense>
              }
            />
            <Route
              path="library/family"
              element={
                <Suspense
                  fallback={<Feedback>Cargando biblioteca familiar…</Feedback>}
                >
                  <FamilyLibraryPage />
                </Suspense>
              }
            />
            <Route
              path="library/storage"
              element={
                <Suspense
                  fallback={<Feedback>Cargando Almacenamiento…</Feedback>}
                >
                  <StoragePage />
                </Suspense>
              }
            />
            <Route
              path="library/presentations"
              element={
                <Suspense
                  fallback={<Feedback>Cargando presentaciones…</Feedback>}
                >
                  <Presentations />
                </Suspense>
              }
            />
            <Route
              path="library/organize"
              element={
                <Suspense fallback={<Feedback>Cargando Organizar…</Feedback>}>
                  <ReviewCenter />
                </Suspense>
              }
            />
            <Route
              element={
                <Suspense fallback={<Feedback>Cargando Álbumes…</Feedback>}>
                  <Outlet />
                </Suspense>
              }
            >
              <Route path="library/albums" element={<AlbumsPage />} />
              <Route
                path="library/albums/folders/:folderId"
                element={<AlbumsPage />}
              />
            </Route>
            <Route
              path="library/tags"
              element={
                <Suspense fallback={<Feedback>Cargando…</Feedback>}>
                  <TagsPage />
                </Suspense>
              }
            />
            <Route
              path="library/places"
              element={
                <Suspense fallback={<Feedback>Cargando mapa…</Feedback>}>
                  <PlacesPage />
                </Suspense>
              }
            />
            <Route
              path="profile"
              element={
                <Suspense fallback={<Feedback>Cargando Perfil…</Feedback>}>
                  <ProfilePage />
                </Suspense>
              }
            />
            <Route
              path="help/:article?"
              element={
                <Suspense fallback={<Feedback>Cargando Ayuda…</Feedback>}>
                  <HelpPage />
                </Suspense>
              }
            />
          </Route>
          <Route
            path="library/:id"
            element={
              <Suspense fallback={<Feedback>Cargando…</Feedback>}>
                <MediaViewerPage />
              </Suspense>
            }
          />
        </Route>
      </Route>
    </Routes>
  );
}
