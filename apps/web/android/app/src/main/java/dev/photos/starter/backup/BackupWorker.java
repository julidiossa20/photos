package dev.photos.starter.backup;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import dev.photos.starter.session.SessionStore;
import dev.photos.starter.transfer.TransferQueue;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Finds new photos and videos and hands them to the upload queue; local files are never modified. */
public final class BackupWorker extends Worker {
    static final String TAG = "photos-backup";
    private static final int BATCH = 300;
    /** Re-scan margin so media that stayed pending for a while (long videos) is still found. */
    private static final long RESCAN_MARGIN_SECONDS = 24 * 60 * 60;

    public BackupWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        boolean trigger = getInputData().getBoolean(BackupScheduler.TRIGGER_KEY, false);
        try {
            if (BackupSettings.load(context).enabled) scan(context);
        } finally {
            if (trigger && BackupSettings.load(context).enabled) BackupScheduler.watchMediaStore(context);
        }
        return Result.success();
    }

    static synchronized void scan(Context context) {
        BackupSettings settings = BackupSettings.load(context);
        String origin = SessionStore.get(context).getServer();
        if (!settings.enabled || origin == null || !MediaCandidates.hasAccess(context)) return;
        if (!settings.photos && !settings.videos) return;
        long startedAt = System.currentTimeMillis();
        TransferQueue queue = TransferQueue.get(context);
        while (true) {
            Set<String> known = queue.knownMedia(origin);
            List<MediaCandidates.Candidate> batch = MediaCandidates.query(context, settings, settings.watermark, known, BATCH);
            if (!batch.isEmpty()) {
                List<TransferQueue.NewItem> items = new ArrayList<>();
                for (MediaCandidates.Candidate candidate : batch) {
                    TransferQueue.NewItem item = new TransferQueue.NewItem();
                    item.uri = candidate.uri.toString();
                    item.name = candidate.name;
                    item.mime = candidate.mime;
                    item.size = candidate.size;
                    item.target = "media";
                    item.source = "backup";
                    item.mediaId = candidate.mediaId;
                    item.lastModified = candidate.dateModified * 1000L;
                    items.add(item);
                    queue.markMedia(origin, candidate.mediaId, BackupSettings.MEDIA_QUEUED);
                }
                queue.enqueue(items);
            }
            if (batch.size() < BATCH) break;
        }
        long watermark = Math.max(settings.watermark, startedAt / 1000L - RESCAN_MARGIN_SECONDS);
        BackupSettings.recordScan(context, watermark, startedAt);
    }
}
