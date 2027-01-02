import { isNative, PhotosNotifications } from '@photos/native';
import type { ApplicationId, DocumentPage } from '@photos/shared';
import { useEffect } from 'react';
import { api, type Snapshot, today, withLists } from '../client';
import { buildReminders } from '../utils/reminders';

/**
 * Android: after Home loads or changes, replaces the scheduled reminders with
 * the current bills, events and document expiries. A failed read keeps the
 * previous reminders instead of cancelling them.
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
      void Promise.all([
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
    }, 1_000);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [allowed, documents, revision]);
}
