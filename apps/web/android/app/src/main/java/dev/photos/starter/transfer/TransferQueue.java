package dev.photos.starter.transfer;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import dev.photos.starter.backup.BackupSettings;
import dev.photos.starter.core.Backoff;
import dev.photos.starter.files.LocalFiles;
import dev.photos.starter.session.SessionStore;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

/** The single persistent upload queue shared by manual uploads, shares, captures and backup. */
public final class TransferQueue {
    public static final String QUEUED = "queued";
    public static final String UPLOADING = "uploading";
    public static final String PAUSED = "paused";
    public static final String FAILED = "failed";
    public static final String COMPLETED = "completed";
    public static final String DUPLICATE = "duplicate";
    public static final String CANCELLED = "cancelled";
    static final String LANE_KEY = "lane";
    static final String BACKUP_KEY = "backup";
    static final String TAG = "photos-transfer";
    private static final String[] MANUAL_LANES = { "transfer-manual-0", "transfer-manual-1" };
    private static final String BACKUP_LANE = "transfer-backup-0";
    private static final String WAKE = "transfer-wake";
    private static final String PREFS = "photos.transfers";
    private static TransferQueue instance;

    /** A new upload request. */
    public static final class NewItem {
        public String uri;
        public String name;
        public String mime;
        public long size;
        public String target;
        public String source;
        public String mediaId;
        public long lastModified;
        /** Home bill or movement a receipt belongs to; both null for plain uploads. */
        public String linkKind;
        public String linkId;
    }

    private final Context context;
    private final TransferDb db;
    private final SharedPreferences prefs;

    private TransferQueue(Context context) {
        this.context = context;
        db = new TransferDb(context);
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static synchronized TransferQueue get(Context context) {
        if (instance == null) instance = new TransferQueue(context.getApplicationContext());
        return instance;
    }

    public synchronized List<String> enqueue(List<NewItem> items) {
        List<String> ids = new ArrayList<>();
        SQLiteDatabase write = db.getWritableDatabase();
        long now = System.currentTimeMillis();
        String status = isPaused() ? PAUSED : QUEUED;
        write.beginTransaction();
        try {
            for (NewItem item : items) {
                String id = UUID.randomUUID().toString();
                ContentValues values = new ContentValues();
                values.put("id", id);
                values.put("client_id", id);
                values.put("uri", item.uri);
                values.put("name", item.name);
                values.put("mime", item.mime);
                values.put("size", item.size);
                values.put("target", item.target);
                values.put("source", item.source);
                values.put("status", status);
                values.put("media_id", item.mediaId);
                if (item.linkKind != null) {
                    values.put("link_kind", item.linkKind);
                    values.put("link_id", item.linkId);
                }
                if (item.lastModified > 0) values.put("last_modified", item.lastModified);
                values.put("created_at", now);
                values.put("updated_at", now);
                write.insertOrThrow(TransferDb.TRANSFERS, null, values);
                ids.add(id);
            }
            write.setTransactionSuccessful();
        } finally {
            write.endTransaction();
        }
        schedule(false);
        PhotosTransferPlugin.emitChanged();
        return ids;
    }

    public synchronized JSObject list() {
        JSArray items = new JSArray();
        long count = 0, pending = 0, failed = 0, completed = 0, bytes = 0, bytesSent = 0;
        String waiting = waitingStatus();
        try (Cursor cursor = db.getReadableDatabase().query(
            TransferDb.TRANSFERS, null, null, null, null, null, "created_at DESC", "1000"
        )) {
            while (cursor.moveToNext()) {
                Transfer transfer = new Transfer(cursor);
                String status = transfer.status;
                if (QUEUED.equals(status) && waiting != null && !transfer.isBackup()) status = waiting;
                JSObject item = new JSObject()
                    .put("id", transfer.id)
                    .put("name", transfer.name)
                    .put("size", transfer.size)
                    .put("bytesSent", transfer.bytesSent)
                    .put("target", transfer.target)
                    .put("source", transfer.source)
                    .put("status", status)
                    .put("updatedAt", transfer.updatedAt);
                if (transfer.error != null) item.put("error", transfer.error);
                if (transfer.linkKind != null) {
                    JSObject link = new JSObject().put("kind", transfer.linkKind).put("id", transfer.linkId);
                    if (transfer.linkStatus != null) link.put("status", transfer.linkStatus);
                    item.put("link", link);
                }
                items.put(item);
                count++;
                if (FAILED.equals(transfer.status)) failed++;
                else if (COMPLETED.equals(transfer.status) || DUPLICATE.equals(transfer.status)) completed++;
                else if (!CANCELLED.equals(transfer.status)) pending++;
                if (!CANCELLED.equals(transfer.status)) {
                    bytes += transfer.size;
                    bytesSent += transfer.bytesSent;
                }
            }
        }
        JSObject totals = new JSObject()
            .put("count", count)
            .put("pending", pending)
            .put("failed", failed)
            .put("completed", completed)
            .put("bytes", bytes)
            .put("bytesSent", bytesSent);
        return new JSObject().put("items", items).put("totals", totals);
    }

    public synchronized void pause() {
        prefs.edit().putBoolean("paused", true).apply();
        setStatus("status IN (?, ?)", new String[] { QUEUED, UPLOADING }, PAUSED);
        WorkManager work = WorkManager.getInstance(context);
        for (String lane : MANUAL_LANES) work.cancelUniqueWork(lane);
        work.cancelUniqueWork(BACKUP_LANE);
        PhotosTransferPlugin.emitChanged();
    }

    public synchronized void resume() {
        prefs.edit().putBoolean("paused", false).apply();
        setStatus("status = ?", new String[] { PAUSED }, QUEUED);
        schedule(false);
        PhotosTransferPlugin.emitChanged();
    }

    /** Marks the item cancelled and returns its server session so the caller can discard it. */
    public synchronized Transfer cancel(String id) {
        Transfer transfer = find(id);
        if (transfer == null || isFinished(transfer.status)) return transfer;
        finish(id, CANCELLED, null);
        return transfer;
    }

    public synchronized void retry(String id) {
        ContentValues values = new ContentValues();
        values.put("status", isPaused() ? PAUSED : QUEUED);
        values.putNull("error");
        values.put("attempts", 0);
        values.put("next_attempt_at", 0);
        values.put("updated_at", System.currentTimeMillis());
        if (id == null) db.getWritableDatabase().update(TransferDb.TRANSFERS, values, "status = ?", new String[] { FAILED });
        else db.getWritableDatabase().update(TransferDb.TRANSFERS, values, "id = ? AND status = ?", new String[] { id, FAILED });
        schedule(false);
        PhotosTransferPlugin.emitChanged();
    }

    public synchronized void clearFinished() {
        db.getWritableDatabase().delete(
            TransferDb.TRANSFERS,
            "status IN (?, ?, ?)",
            new String[] { COMPLETED, DUPLICATE, CANCELLED }
        );
        PhotosTransferPlugin.emitChanged();
    }

    public synchronized void setConstraints(boolean wifiOnly, boolean chargingOnly) {
        prefs.edit().putBoolean("wifiOnly", wifiOnly).putBoolean("chargingOnly", chargingOnly).apply();
        schedule(true);
        PhotosTransferPlugin.emitChanged();
    }

    /** Drops every transfer and pending outbox file, used when the server changes. */
    public synchronized void clearAll() {
        WorkManager.getInstance(context).cancelAllWorkByTag(TAG);
        for (String uri : referencedUris()) LocalFiles.deleteOutboxFile(context, Uri.parse(uri));
        db.getWritableDatabase().delete(TransferDb.TRANSFERS, null, null);
        db.getWritableDatabase().delete(TransferDb.BACKUP_MEDIA, null, null);
        PhotosTransferPlugin.emitChanged();
    }

    /** Content URIs still needed by unfinished transfers. */
    public synchronized Set<String> referencedUris() {
        Set<String> uris = new HashSet<>();
        try (Cursor cursor = db.getReadableDatabase().query(
            TransferDb.TRANSFERS, new String[] { "uri" }, "status NOT IN (?, ?, ?)",
            new String[] { COMPLETED, DUPLICATE, CANCELLED }, null, null, null
        )) {
            while (cursor.moveToNext()) uris.add(cursor.getString(0));
        }
        return uris;
    }

    // Backup bookkeeping, scoped by server origin.

    public synchronized Set<String> knownMedia(String origin) {
        Set<String> ids = new HashSet<>();
        try (Cursor cursor = db.getReadableDatabase().query(
            TransferDb.BACKUP_MEDIA, new String[] { "media_id" }, "origin = ?", new String[] { origin }, null, null, null
        )) {
            while (cursor.moveToNext()) ids.add(cursor.getString(0));
        }
        return ids;
    }

    public synchronized void markMedia(String origin, String mediaId, String state) {
        if (origin == null || mediaId == null) return;
        ContentValues values = new ContentValues();
        values.put("origin", origin);
        values.put("media_id", mediaId);
        values.put("state", state);
        db.getWritableDatabase().insertWithOnConflict(TransferDb.BACKUP_MEDIA, null, values, SQLiteDatabase.CONFLICT_REPLACE);
    }

    /** Drops unfinished backup uploads after backup is turned off, so a later re-enable scans them again. */
    public synchronized void dropBackupPending(String origin) {
        db.getWritableDatabase().delete(
            TransferDb.TRANSFERS,
            "source = 'backup' AND status NOT IN (?, ?, ?)",
            new String[] { COMPLETED, DUPLICATE, CANCELLED }
        );
        if (origin != null) {
            db.getWritableDatabase().delete(
                TransferDb.BACKUP_MEDIA, "origin = ? AND state = ?", new String[] { origin, BackupSettings.MEDIA_QUEUED }
            );
        }
        WorkManager.getInstance(context).cancelUniqueWork(BACKUP_LANE);
        PhotosTransferPlugin.emitChanged();
    }

    /** Applies new backup network/charging constraints to the backup lane. */
    public void rescheduleBackup() {
        if (!hasQueued(true)) return;
        BackupSettings backup = BackupSettings.load(context);
        ensure(WorkManager.getInstance(context), BACKUP_LANE, true, constraints(backup.wifiOnly, backup.chargingOnly), true);
    }

    /** {backedUp, pending, failed} for the backup of one server. */
    public synchronized long[] backupCounts(String origin) {
        long[] counts = new long[3];
        if (origin == null) return counts;
        try (Cursor cursor = db.getReadableDatabase().rawQuery(
            "SELECT state, COUNT(*) FROM " + TransferDb.BACKUP_MEDIA + " WHERE origin = ? GROUP BY state",
            new String[] { origin }
        )) {
            while (cursor.moveToNext()) {
                if (BackupSettings.MEDIA_DONE.equals(cursor.getString(0))) counts[0] += cursor.getLong(1);
                else if (BackupSettings.MEDIA_QUEUED.equals(cursor.getString(0))) counts[1] += cursor.getLong(1);
            }
        }
        try (Cursor cursor = db.getReadableDatabase().rawQuery(
            "SELECT COUNT(*) FROM " + TransferDb.TRANSFERS + " WHERE source = 'backup' AND status = ?",
            new String[] { FAILED }
        )) {
            if (cursor.moveToFirst()) counts[2] = cursor.getLong(0);
        }
        return counts;
    }

    // Worker side.

    /** Atomically takes the next ready item for a lane. */
    synchronized Transfer claim(boolean backup) {
        long now = System.currentTimeMillis();
        try (Cursor cursor = db.getReadableDatabase().query(
            TransferDb.TRANSFERS, null,
            "status = ? AND next_attempt_at <= ? AND " + (backup ? "source = 'backup'" : "source <> 'backup'"),
            new String[] { QUEUED, String.valueOf(now) }, null, null, "created_at ASC", "1"
        )) {
            if (!cursor.moveToFirst()) return null;
            Transfer transfer = new Transfer(cursor);
            ContentValues values = new ContentValues();
            values.put("status", UPLOADING);
            values.put("updated_at", now);
            db.getWritableDatabase().update(TransferDb.TRANSFERS, values, "id = ?", new String[] { transfer.id });
            return transfer;
        }
    }

    /** Earliest retry time among queued items of a lane: 0 when one is ready now, -1 when none is queued. */
    synchronized long earliestAttempt(boolean backup) {
        try (Cursor cursor = db.getReadableDatabase().rawQuery(
            "SELECT MIN(next_attempt_at) FROM " + TransferDb.TRANSFERS + " WHERE status = ? AND " +
            (backup ? "source = 'backup'" : "source <> 'backup'"),
            new String[] { QUEUED }
        )) {
            if (!cursor.moveToFirst() || cursor.isNull(0)) return -1;
            long next = cursor.getLong(0);
            return next <= System.currentTimeMillis() ? 0 : next;
        }
    }

    /** A constraint-free one-off that re-runs {@link #schedule} when delayed retries become due. */
    void scheduleWake(long at) {
        long delay = Math.max(0, at - System.currentTimeMillis());
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(UploadWorker.class)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .addTag(TAG)
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(WAKE, ExistingWorkPolicy.REPLACE, request);
    }

    synchronized Transfer find(String id) {
        try (Cursor cursor = db.getReadableDatabase().query(
            TransferDb.TRANSFERS, null, "id = ?", new String[] { id }, null, null, null
        )) {
            return cursor.moveToFirst() ? new Transfer(cursor) : null;
        }
    }

    /** The current status, so workers notice pause or cancellation between buffers. */
    synchronized String statusOf(String id) {
        Transfer transfer = find(id);
        return transfer == null ? CANCELLED : transfer.status;
    }

    /** Whether Home linked the receipt ("linked") or kept it pending ("pending"). */
    synchronized void saveLinkStatus(String id, String status) {
        if (status == null) return;
        ContentValues values = new ContentValues();
        values.put("link_status", status);
        update(id, values);
    }

    synchronized void saveSession(String id, String sessionId) {
        ContentValues values = new ContentValues();
        if (sessionId == null) values.putNull("session_id");
        else values.put("session_id", sessionId);
        update(id, values);
    }

    /** Starts over with a new client id after the server closed the previous session for good. */
    synchronized void resetSession(String id) {
        ContentValues values = new ContentValues();
        values.put("client_id", UUID.randomUUID().toString());
        values.putNull("session_id");
        values.put("bytes_sent", 0);
        update(id, values);
    }

    synchronized void saveProgress(String id, long bytesSent) {
        ContentValues values = new ContentValues();
        values.put("bytes_sent", bytesSent);
        update(id, values);
    }

    /** Final state for an item; outbox copies are removed once they are no longer needed. */
    synchronized void finish(String id, String status, String error) {
        Transfer transfer = find(id);
        if (transfer == null) return;
        ContentValues values = new ContentValues();
        values.put("status", status);
        if (error == null) values.putNull("error");
        else values.put("error", error);
        if (COMPLETED.equals(status) || DUPLICATE.equals(status)) values.put("bytes_sent", transfer.size);
        update(id, values);
        if (!FAILED.equals(status)) LocalFiles.deleteOutboxFile(context, Uri.parse(transfer.uri));
        if (transfer.isBackup() && transfer.mediaId != null) {
            String origin = SessionStore.get(context).getServer();
            if (COMPLETED.equals(status) || DUPLICATE.equals(status)) markMedia(origin, transfer.mediaId, BackupSettings.MEDIA_DONE);
            else if (CANCELLED.equals(status) || "invalid".equals(error)) markMedia(origin, transfer.mediaId, BackupSettings.MEDIA_REJECTED);
        }
        PhotosTransferPlugin.emitChanged();
    }

    /** Records a retryable failure; returns true when the item exhausted its attempts and failed. */
    synchronized boolean failTransient(String id, String error) {
        Transfer transfer = find(id);
        if (transfer == null) return false;
        int attempts = transfer.attempts + 1;
        if (Backoff.exhausted(attempts)) {
            finish(id, FAILED, error);
            return true;
        }
        ContentValues values = new ContentValues();
        values.put("attempts", attempts);
        values.put("error", error);
        values.put("next_attempt_at", System.currentTimeMillis() + Backoff.delayMillis(attempts));
        values.put("status", UPLOADING.equals(transfer.status) ? QUEUED : transfer.status);
        update(id, values);
        PhotosTransferPlugin.emitChanged();
        return false;
    }

    /** Returns an interrupted item to the queue unless the user paused or cancelled it meanwhile. */
    synchronized void release(String id) {
        ContentValues values = new ContentValues();
        values.put("status", QUEUED);
        values.put("updated_at", System.currentTimeMillis());
        db.getWritableDatabase().update(
            TransferDb.TRANSFERS, values, "id = ? AND status = ?", new String[] { id, UPLOADING }
        );
    }

    /** Called on start: items left "uploading" by a killed process become queued again. */
    public synchronized void recover() {
        WorkManager work = WorkManager.getInstance(context);
        boolean running = isRunning(work, BACKUP_LANE);
        for (String lane : MANUAL_LANES) running |= isRunning(work, lane);
        if (!running) setStatus("status = ?", new String[] { UPLOADING }, QUEUED);
        schedule(false);
    }

    private static boolean isRunning(WorkManager work, String lane) {
        try {
            for (WorkInfo info : work.getWorkInfosForUniqueWork(lane).get()) {
                if (info.getState() == WorkInfo.State.RUNNING) return true;
            }
        } catch (ExecutionException error) {
            return true;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return true;
        }
        return false;
    }

    boolean isPaused() {
        return prefs.getBoolean("paused", false);
    }

    public void schedule(boolean replace) {
        WorkManager work = WorkManager.getInstance(context);
        if (hasQueued(false)) {
            Constraints constraints = constraints(prefs.getBoolean("wifiOnly", false), prefs.getBoolean("chargingOnly", false));
            for (String lane : MANUAL_LANES) ensure(work, lane, false, constraints, replace);
        }
        if (hasQueued(true)) {
            BackupSettings backup = BackupSettings.load(context);
            ensure(work, BACKUP_LANE, true, constraints(backup.wifiOnly, backup.chargingOnly), replace);
        }
    }

    private void ensure(WorkManager work, String lane, boolean backup, Constraints constraints, boolean replace) {
        if (!replace && hasPendingWork(work, lane)) return;
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(UploadWorker.class)
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, Backoff.BASE_MILLIS, TimeUnit.MILLISECONDS)
            .setInputData(new Data.Builder().putString(LANE_KEY, lane).putBoolean(BACKUP_KEY, backup).build())
            .addTag(TAG)
            .build();
        work.enqueueUniqueWork(lane, replace ? ExistingWorkPolicy.REPLACE : ExistingWorkPolicy.APPEND_OR_REPLACE, request);
    }

    /** True when a lane already has a not-yet-started run that will pick up new items. */
    private static boolean hasPendingWork(WorkManager work, String lane) {
        try {
            for (WorkInfo info : work.getWorkInfosForUniqueWork(lane).get()) {
                if (info.getState() == WorkInfo.State.ENQUEUED || info.getState() == WorkInfo.State.BLOCKED) return true;
            }
        } catch (ExecutionException error) {
            return false;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
        return false;
    }

    static Constraints constraints(boolean wifiOnly, boolean chargingOnly) {
        return new Constraints.Builder()
            .setRequiredNetworkType(wifiOnly ? NetworkType.UNMETERED : NetworkType.CONNECTED)
            .setRequiresCharging(chargingOnly)
            .build();
    }

    private boolean hasQueued(boolean backup) {
        try (Cursor cursor = db.getReadableDatabase().rawQuery(
            "SELECT COUNT(*) FROM " + TransferDb.TRANSFERS + " WHERE status = ? AND " +
            (backup ? "source = 'backup'" : "source <> 'backup'"),
            new String[] { QUEUED }
        )) {
            return cursor.moveToFirst() && cursor.getLong(0) > 0;
        }
    }

    /** waiting_network / waiting_charging for manual items whose constraints are not met right now. */
    private String waitingStatus() {
        boolean wifiOnly = prefs.getBoolean("wifiOnly", false);
        ConnectivityManager connectivity = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities capabilities = null;
        if (connectivity != null) {
            Network active = connectivity.getActiveNetwork();
            if (active != null) capabilities = connectivity.getNetworkCapabilities(active);
        }
        boolean online = capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        if (!online || (wifiOnly && connectivity.isActiveNetworkMetered())) return "waiting_network";
        if (prefs.getBoolean("chargingOnly", false)) {
            BatteryManager battery = (BatteryManager) context.getSystemService(Context.BATTERY_SERVICE);
            if (battery != null && !battery.isCharging()) return "waiting_charging";
        }
        return null;
    }

    private static boolean isFinished(String status) {
        return COMPLETED.equals(status) || DUPLICATE.equals(status) || CANCELLED.equals(status);
    }

    private void setStatus(String where, String[] args, String status) {
        ContentValues values = new ContentValues();
        values.put("status", status);
        values.put("updated_at", System.currentTimeMillis());
        db.getWritableDatabase().update(TransferDb.TRANSFERS, values, where, args);
    }

    private void update(String id, ContentValues values) {
        values.put("updated_at", System.currentTimeMillis());
        db.getWritableDatabase().update(TransferDb.TRANSFERS, values, "id = ?", new String[] { id });
    }
}
