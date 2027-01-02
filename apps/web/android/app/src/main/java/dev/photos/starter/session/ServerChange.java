package dev.photos.starter.session;

import android.content.Context;
import dev.photos.starter.BuildConfig;
import dev.photos.starter.backup.BackupSettings;
import dev.photos.starter.core.Origins;
import dev.photos.starter.notify.ReminderSync;
import dev.photos.starter.transfer.TransferQueue;

/** Server origin of this installation: fixed by the build (one APK per deployment) or chosen by the user. */
public final class ServerChange {
    private ServerChange() {}

    /** Origin baked into a release build (ANDROID_API_ORIGIN), or null when the user chooses the server. */
    public static String fixedOrigin() {
        String origin = BuildConfig.SERVER_ORIGIN;
        if (origin == null || origin.isEmpty()) return null;
        try {
            return Origins.normalize(origin);
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    /** Stores the origin; when it changes, drops the session, pending uploads and backup state of the old server. */
    public static void apply(Context context, String origin) {
        SessionStore store = SessionStore.get(context);
        String previous = store.getServer();
        if (store.setServer(origin)) {
            TransferQueue.get(context).clearAll();
            BackupSettings.resetForServerChange(context, previous);
            ReminderSync.reset(context);
        }
    }

    /** Applies the fixed origin, if any (first start or after an update that changed it). Call off the main thread. */
    public static void adoptFixed(Context context) {
        String fixed = fixedOrigin();
        if (fixed != null) apply(context, fixed);
    }
}
