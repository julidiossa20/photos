package dev.photos.starter.backup;

import android.content.Context;
import android.provider.MediaStore;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.concurrent.TimeUnit;

/** Periodic scan plus a MediaStore content trigger, active only while backup is enabled. */
final class BackupScheduler {
    static final String TRIGGER_KEY = "trigger";
    private static final String PERIODIC = "backup-periodic";
    private static final String TRIGGER = "backup-trigger";
    private static final String NOW = "backup-now";

    private BackupScheduler() {}

    static void apply(Context context, BackupSettings settings) {
        WorkManager work = WorkManager.getInstance(context);
        if (!settings.enabled) {
            work.cancelUniqueWork(PERIODIC);
            work.cancelUniqueWork(TRIGGER);
            work.cancelUniqueWork(NOW);
            return;
        }
        PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(BackupWorker.class, 6, TimeUnit.HOURS)
            .addTag(BackupWorker.TAG)
            .build();
        work.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, periodic);
        watchMediaStore(context);
    }

    /** Content URI triggers fire once, so the worker re-arms this after each run. */
    static void watchMediaStore(Context context) {
        Constraints constraints = new Constraints.Builder()
            .addContentUriTrigger(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true)
            .addContentUriTrigger(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true)
            .setTriggerContentUpdateDelay(1, TimeUnit.MINUTES)
            .setTriggerContentMaxDelay(10, TimeUnit.MINUTES)
            .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(BackupWorker.class)
            .setConstraints(constraints)
            .setInputData(new Data.Builder().putBoolean(TRIGGER_KEY, true).build())
            .addTag(BackupWorker.TAG)
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(TRIGGER, ExistingWorkPolicy.REPLACE, request);
    }

    static void runNow(Context context) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(BackupWorker.class).addTag(BackupWorker.TAG).build();
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, request);
    }
}
