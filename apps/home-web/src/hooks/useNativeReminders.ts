import { isNative, nativeErrorCode, PhotosNotifications } from '@photos/native';
import type { ApplicationId, DocumentPage } from '@photos/shared';
import { useEffect } from 'react';
import { api, type Snapshot, today, withLists } from '../client';
import { buildReminders, shouldUseWebReminders } from '../utils/reminders';

/**
 * Android: after Home loads or changes, asks the phone to read the reminder
 * feed now (the same sync that runs in the background). Servers or app
 * versions without it get the set built here; both go through the same
 * per-key store on the phone, so nothing is scheduled twice. A failed read
 * keeps the previous reminders instead of cancelling them.
 */
export function useNativeReminders({
  allowed,
  applications,
  revision,
}: {
  allowed: boolean;
  applications: readonly ApplicationId[];
  revision: number;
}) {
  const documents = applications.includes('documents');
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision reloads reminders after each mutation.
  useEffect(() => {
    if (!allowed || !isNative()) return;
    const request = new AbortController();
    const { signal } = request;
    const timer = window.setTimeout(() => {
      const day = today();
      const values = new URLSearchParams({
        month: `${day.slice(0, 7)}-01`,
        view: 'start',
        today: day,
      });
      const fromWeb = () =>
        Promise.all([
          api.home<Snapshot>(`?${values}`, {}, signal).then(withLists),
          documents
            ? api
                .documents<DocumentPage>('?view=expiring', {}, signal)
                .then((page) => page.items)
            : Promise.resolve([]),
        ])
          .then(([snapshot, expiring]) => {
            if (signal.aborted) return;
            return PhotosNotifications.syncReminders({
              reminders: buildReminders({
                bills: snapshot.data.bills,
                events: snapshot.data.events,
                documents: expiring.flatMap((item) =>
                  item.expiresOn
                    ? [
                        {
                          id: item.id,
                          name: item.name,
                          expiresOn: item.expiresOn,
                        },
                      ]
                    : [],
                ),
              }),
            });
          })
          .catch(() => undefined);
      void PhotosNotifications.syncNow().catch((error: unknown) =>
        signal.aborted || !shouldUseWebReminders(nativeErrorCode(error))
          ? undefined
          : fromWeb(),
      );
    }, 1_000);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [allowed, documents, revision]);
}
