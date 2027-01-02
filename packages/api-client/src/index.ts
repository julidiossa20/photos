import { accountsClient } from './accounts.js';
import { albumsClient } from './albums.js';
import { androidClient } from './android.js';
import { androidBuilderClient } from './android-builder.js';
import { ecosystemClient } from './ecosystem.js';
import { familyClient } from './family.js';
import { importsClient } from './imports.js';
import { mediaClient } from './media.js';
import { placesClient } from './places.js';
import { type ClientOptions, createSession } from './session.js';
import { uploadsClient } from './uploads.js';

export type { AndroidReleaseUpload } from './android.js';
export { ApiError } from './errors.js';
export type { Authentication, SecureTokenStore } from './session.js';
export function createApi(options: ClientOptions) {
  const session = createSession(options);
  const { register, login, logout, suspendFamilyRequests, setFamilyContext } =
    session;
  return {
    register,
    login,
    logout,
    suspendFamilyRequests,
    setFamilyContext,
    ...ecosystemClient(session),
    ...familyClient(session),
    ...accountsClient(session),
    ...mediaClient(session),
    ...albumsClient(session),
    ...importsClient(session),
    ...placesClient(session),
    ...uploadsClient(session),
    ...androidClient(session),
    ...androidBuilderClient(session),
  };
}
