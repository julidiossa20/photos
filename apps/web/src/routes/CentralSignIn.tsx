import { signInUrl } from '@photos/shared';
import { useEffect } from 'react';
import { Feedback } from '../components/core/Feedback';

export const browserNavigation = {
  replace(url: string) {
    window.location.replace(url);
  },
};

/** Sends the web build to the central sign-in page and back afterwards. */
export function CentralSignIn({
  returnTo = '/library',
  register = false,
}: {
  returnTo?: string;
  register?: boolean;
}) {
  const target = signInUrl(returnTo, register ? 'register' : undefined);
  useEffect(() => {
    browserNavigation.replace(target);
  }, [target]);
  return <Feedback>Abriendo el inicio de sesión…</Feedback>;
}
