package dev.photos.starter.notify;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.session.SessionStore;

/** Periodic and on-demand reminder sync; transient failures are retried with WorkManager backoff. */
public final class ReminderWorker extends Worker {
    private static final int MAX_ATTEMPTS = 3;

    public ReminderWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        // Without a server or permission to notify there is nothing useful to fetch.
        if (SessionStore.get(context).getServer() == null || !Notifier.hasPermission(context)) return Result.success();
        try {
            ReminderSync.run(context);
            return Result.success();
        } catch (CodedException error) {
            String code = error.getCode();
            if (NetErrors.AUTH.equals(code)) {
                // The session ended: stop syncing until the next sign-in.
                ReminderSync.reset(context);
                return Result.success();
            }
            if (NetErrors.NOT_FOUND.equals(code) || NetErrors.INVALID.equals(code)) return Result.success();
            return getRunAttemptCount() < MAX_ATTEMPTS ? Result.retry() : Result.success();
        }
    }
}
