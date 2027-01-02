package dev.photos.starter.notify;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import dev.photos.starter.core.AppDirs;
import dev.photos.starter.core.Background;
import dev.photos.starter.session.ServerChange;

/**
 * Not exported: reminder alarms come from this app's own PendingIntents, and the system may still deliver
 * BOOT_COMPLETED and MY_PACKAGE_REPLACED to non-exported receivers.
 */
public final class SystemReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final Context app = context.getApplicationContext();
        final String action = intent.getAction();
        final String key = Reminders.keyOf(intent);
        if (action == null) return;
        final PendingResult pending = goAsync();
        Background.run(() -> {
            try {
                if (Reminders.ACTION.equals(action)) {
                    if (key != null) Reminders.fire(app, key);
                } else if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
                    Reminders.rescheduleAll(app);
                    ReminderSync.resumeIfSignedIn(app);
                } else if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
                    // A build with another fixed server drops the old session before anything syncs.
                    ServerChange.adoptFixed(app);
                    Reminders.rescheduleAll(app);
                    ReminderSync.resumeIfSignedIn(app);
                    AppDirs.deleteChildren(AppDirs.update(app));
                }
            } finally {
                pending.finish();
            }
        });
    }
}
