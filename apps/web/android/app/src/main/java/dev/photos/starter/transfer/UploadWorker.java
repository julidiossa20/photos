package dev.photos.starter.transfer;

import android.content.Context;
import android.content.pm.ServiceInfo;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.work.ForegroundInfo;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import dev.photos.starter.notify.Notifier;

/**
 * Processes one lane of the queue until nothing is ready. Retry timing is kept per item in the queue, so a failing
 * file never delays the others; a wake-up work re-runs the lanes when delayed retries are due.
 */
public final class UploadWorker extends Worker {
    private static final long FOREGROUND_MIN_BYTES = 10L * 1024 * 1024;
    private static final long EMIT_INTERVAL = 500;
    private static final long STATUS_INTERVAL = 1000;

    public UploadWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        TransferQueue queue = TransferQueue.get(context);
        String lane = getInputData().getString(TransferQueue.LANE_KEY);
        if (lane == null) {
            queue.schedule(false);
            return Result.success();
        }
        if (queue.isPaused()) return Result.success();
        boolean backup = getInputData().getBoolean(TransferQueue.BACKUP_KEY, false);
        ResumableUploader uploader = new ResumableUploader(context, queue);
        int completed = 0;
        int failed = 0;
        long wakeAt = -1;
        Transfer transfer;
        while (!isStopped() && (transfer = queue.claim(backup)) != null) {
            Tracker tracker = new Tracker(queue, transfer, lane);
            try {
                String status = uploader.upload(transfer, tracker);
                queue.finish(transfer.id, status, null);
                PhotosTransferPlugin.emitProgress(transfer.id, transfer.size, transfer.size, status, 0);
                completed++;
            } catch (ResumableUploader.Stopped stopped) {
                queue.release(transfer.id);
                // Only this item was paused or cancelled; the rest of the lane keeps going.
                if (isStopped() || queue.isPaused()) break;
            } catch (ResumableUploader.Failure failure) {
                if (!failure.retryable) {
                    queue.finish(transfer.id, TransferQueue.FAILED, failure.code);
                    failed++;
                } else if (queue.failTransient(transfer.id, failure.code)) {
                    failed++;
                } else {
                    // The server or network is struggling: stop this run and come back when this item is due.
                    Transfer retry = queue.find(transfer.id);
                    wakeAt = retry == null ? -1 : retry.nextAttemptAt;
                    break;
                }
            } catch (RuntimeException error) {
                if (queue.failTransient(transfer.id, "server")) failed++;
            }
        }
        if (isStopped()) return Result.success();
        if (wakeAt < 0) wakeAt = queue.earliestAttempt(backup);
        if (wakeAt > 0) queue.scheduleWake(wakeAt);
        report(context, backup, completed, failed);
        return Result.success();
    }

    private static void report(Context context, boolean backup, int completed, int failed) {
        if (completed == 0 && failed == 0) return;
        String category = backup ? Notifier.BACKUP : Notifier.UPLOADS;
        int id = backup ? 2002 : 2001;
        if (failed > 0) {
            Notifier.post(
                context,
                category,
                id,
                backup ? "Copia de seguridad con errores" : "Hay subidas con errores",
                failed + (failed == 1 ? " archivo no se pudo subir." : " archivos no se pudieron subir.") +
                " Revísalos en Transferencias."
            );
        } else {
            Notifier.post(
                context,
                category,
                id,
                backup ? "Copia de seguridad al día" : "Subidas terminadas",
                completed + (completed == 1 ? " archivo subido." : " archivos subidos.")
            );
        }
    }

    /** Throttled progress, speed and cancellation checks for the item being uploaded. */
    private final class Tracker implements ResumableUploader.Control {
        private final TransferQueue queue;
        private final Transfer transfer;
        private final String lane;
        private boolean foreground;
        private boolean foregroundRefused;
        private long lastEmit;
        private long lastStatusCheck;
        private long lastBytes = -1;
        private boolean active = true;

        Tracker(TransferQueue queue, Transfer transfer, String lane) {
            this.queue = queue;
            this.transfer = transfer;
            this.lane = lane;
        }

        @Override
        public boolean stopped() {
            if (isStopped()) return true;
            long now = System.currentTimeMillis();
            if (now - lastStatusCheck >= STATUS_INTERVAL) {
                lastStatusCheck = now;
                active = TransferQueue.UPLOADING.equals(queue.statusOf(transfer.id));
            }
            return !active;
        }

        @Override
        public void progress(long bytesSent) {
            long now = System.currentTimeMillis();
            if (lastBytes >= 0 && now - lastEmit < EMIT_INTERVAL) return;
            double speed = lastBytes >= 0 && now > lastEmit ? (bytesSent - lastBytes) * 1000.0 / (now - lastEmit) : 0;
            lastEmit = now;
            lastBytes = bytesSent;
            PhotosTransferPlugin.emitProgress(transfer.id, bytesSent, transfer.size, TransferQueue.UPLOADING, Math.max(0, speed));
            if (!foregroundRefused && (foreground || transfer.size - bytesSent >= FOREGROUND_MIN_BYTES)) {
                showForeground(bytesSent);
            }
        }

        private void showForeground(long bytesSent) {
            int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0;
            ForegroundInfo info = new ForegroundInfo(
                lane.hashCode(),
                Notifier.progress(getApplicationContext(), "Subiendo " + transfer.name, bytesSent, transfer.size),
                type
            );
            try {
                setForegroundAsync(info).get();
                foreground = true;
            } catch (Exception error) {
                foregroundRefused = true;
                // Android may refuse a foreground start from the background; the upload continues regardless.
                if (error instanceof InterruptedException) Thread.currentThread().interrupt();
            }
        }
    }
}
