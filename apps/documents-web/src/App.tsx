import type { FamilyStatus, UserProfile } from '@photos/shared';
import { signInUrl } from '@photos/shared';
import { ApiError } from '@photos/api-client';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { api, contextEvent, message } from './api';
import { Library } from './Library';
import { Viewer } from './Viewer';
import { OrganizePage } from './components/pages/organize/OrganizePage';

import { DocumentsHeader } from './components/views/DocumentsHeader';
type Session = { user: UserProfile; family: FamilyStatus };

export default function App() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let active = controller;
    let current: Session | undefined;
    function reload() {
      api.suspendFamilyRequests();
      active.abort();
      setSession(undefined);
      window.location.reload();
    }
    async function read() {
      active.abort();
      active = new AbortController();
      const { signal } = active;
      try {
        const user = await api.me(signal);
        if (user.passwordTemporary) {
          window.location.replace('/auth/?view=profile');
          return;
        }
        const family = await api.familyStatus(signal);
        if (signal.aborted) return;
        if (current && current.family.contextId !== family.contextId) {
          reload();
          return;
        }
        if (
          current?.family.epoch === family.epoch &&
          current?.family.admin === family.admin &&
          current?.user.id === user.id
        )
          return;
        api.setFamilyContext(family.contextId);
        current = { user, family };
        setSession(current);
        setError('');
      } catch (failure) {
        if (signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) {
          const { pathname, search, hash } = window.location;
          window.location.replace(signInUrl(pathname + search + hash));
          return;
        }
        current = undefined;
        setSession(undefined);
        setError(message(failure));
      }
    }
    function storage(event: StorageEvent) {
      if (event.key === contextEvent) reload();
    }
    function pageHide(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    function pageShow(event: PageTransitionEvent) {
      if (event.persisted) reload();
    }
    void read();
    const interval = window.setInterval(() => void read(), 15_000);
    window.addEventListener('focus', read);
    window.addEventListener('storage', storage);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    return () => {
      active.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', read);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
    };
  }, []);
  if (!session)
    return (
      <main className="documents-loading">
        {error ? (
          <Feedback error>{error}</Feedback>
        ) : (
          <Feedback>Abriendo Documents…</Feedback>
        )}
      </main>
    );
  const { user, family } = session;
  if (!family.applications?.includes('documents'))
    return (
      <main className="documents-loading">
        <Feedback>Tu cuenta no tiene acceso a Documents.</Feedback>
        <a href="/auth/">Ver tus aplicaciones</a>
      </main>
    );
  return (
    <div key={`${family.contextId}:${family.epoch}`}>
      <a className="skip-documents" href="#documents-main">
        Saltar al contenido
      </a>
      <DocumentsHeader user={user} family={family} />
      <Routes>
        <Route
          index
          element={<Library admin={family.admin} context={family.contextId} />}
        />
        <Route
          path="organize"
          element={<OrganizePage admin={family.admin} />}
        />
        <Route path="view/:id" element={<Viewer admin={family.admin} />} />
        <Route
          path="*"
          element={
            <main className="documents-loading">
              <Feedback>No encontramos esa página.</Feedback>
              <Link to="/">Volver a Documentos</Link>
            </main>
          }
        />
      </Routes>
    </div>
  );
}
