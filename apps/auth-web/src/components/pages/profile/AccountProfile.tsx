import { applicationDetails, type UserProfile } from '@photos/shared';
import { AccountSessions } from '@photos/ui/AccountSessions';
import { Panel } from '@photos/ui/Panel';
import { PasswordChangeForm } from '@photos/ui/PasswordChangeForm';
import { api } from '../../../client';

import type { ApplicationId } from '@photos/shared';

export function AccountProfile({
  user,
  returnApp,
}: {
  user: UserProfile;
  returnApp?: ApplicationId;
}) {
  return (
    <Panel>
      <h1>
        {user.passwordTemporary ? 'Cambia la contraseña temporal' : 'Mi cuenta'}
      </h1>
      <p>
        {user.name} · {user.email}
      </p>
      {returnApp && (
        <a href={applicationDetails[returnApp].href}>
          Volver a {applicationDetails[returnApp].label}
        </a>
      )}
      <PasswordChangeForm
        onChange={api.changePassword}
        minimum={user.role === 'ADMIN' ? 12 : 4}
        onSuccess={() => {
          if (user.passwordTemporary) window.location.replace('/auth/');
        }}
      />
      {!user.passwordTemporary && (
        <section id="sessions">
          <AccountSessions
            list={api.listSessions}
            revokeSession={api.revokeSession}
          />
        </section>
      )}
    </Panel>
  );
}
