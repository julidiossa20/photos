package dev.photos.starter.backup;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** MediaStore queries for backup: folders (buckets) and photos/videos added since a watermark. */
final class MediaCandidates {
    /** A local photo or video that may be backed up. */
    static final class Candidate {
        String mediaId;
        Uri uri;
        String name;
        String mime;
        long size;
        long dateAdded;
        long dateModified;
    }

    /** Folder with the number of items visible to the app. */
    static final class FolderCount {
        final String id;
        final String name;
        int count;

        FolderCount(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    private static final String BUCKET_ID = "bucket_id";
    private static final String BUCKET_NAME = "bucket_display_name";
    private static final String[] COLUMNS = {
        MediaStore.MediaColumns._ID,
        MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.MIME_TYPE,
        MediaStore.MediaColumns.SIZE,
        MediaStore.MediaColumns.DATE_ADDED,
        MediaStore.MediaColumns.DATE_MODIFIED,
        BUCKET_ID,
        BUCKET_NAME,
    };

    private MediaCandidates() {}

    static List<Uri> collections(boolean photos, boolean videos) {
        List<Uri> result = new ArrayList<>();
        if (photos) result.add(MediaStore.Images.Media.EXTERNAL_CONTENT_URI);
        if (videos) result.add(MediaStore.Video.Media.EXTERNAL_CONTENT_URI);
        return result;
    }

    static List<FolderCount> folders(Context context) {
        Map<String, FolderCount> folders = new LinkedHashMap<>();
        for (Uri collection : collections(true, true)) {
            try (Cursor cursor = context.getContentResolver().query(
                collection, new String[] { BUCKET_ID, BUCKET_NAME }, visibleOnly(null), null, BUCKET_NAME + " ASC"
            )) {
                if (cursor == null) continue;
                while (cursor.moveToNext()) {
                    String id = cursor.getString(0);
                    if (id == null) continue;
                    FolderCount folder = folders.get(id);
                    if (folder == null) {
                        String name = cursor.getString(1);
                        folder = new FolderCount(id, name == null || name.isEmpty() ? "Sin nombre" : name);
                        folders.put(id, folder);
                    }
                    folder.count++;
                }
            } catch (SecurityException ignored) {
                // Without media permission there are no folders to show.
            }
        }
        return new ArrayList<>(folders.values());
    }

    /**
     * Candidates added at or after {@code sinceSeconds}, oldest first, skipping already known media ids.
     * Stops after {@code limit} new items so one run stays short.
     */
    static List<Candidate> query(
        Context context, BackupSettings settings, long sinceSeconds, Set<String> known, int limit
    ) {
        List<Candidate> result = new ArrayList<>();
        List<String> folderIds = settings.folderIds();
        StringBuilder selection = new StringBuilder(MediaStore.MediaColumns.DATE_ADDED + " >= ?");
        List<String> args = new ArrayList<>();
        args.add(String.valueOf(sinceSeconds));
        if (!folderIds.isEmpty()) {
            selection.append(" AND ").append(BUCKET_ID).append(" IN (");
            for (int index = 0; index < folderIds.size(); index++) {
                selection.append(index == 0 ? "?" : ",?");
                args.add(folderIds.get(index));
            }
            selection.append(")");
        }
        String where = visibleOnly(selection.toString());
        String[] whereArgs = args.toArray(new String[0]);
        for (Uri collection : collections(settings.photos, settings.videos)) {
            String prefix = collection.equals(MediaStore.Video.Media.EXTERNAL_CONTENT_URI) ? "video:" : "image:";
            try (Cursor cursor = context.getContentResolver().query(
                collection, COLUMNS, where, whereArgs, MediaStore.MediaColumns.DATE_ADDED + " ASC"
            )) {
                if (cursor == null) continue;
                while (cursor.moveToNext() && result.size() < limit) {
                    long id = cursor.getLong(0);
                    String mediaId = prefix + id;
                    long size = cursor.isNull(3) ? 0 : cursor.getLong(3);
                    if (known.contains(mediaId) || size <= 0) continue;
                    Candidate candidate = new Candidate();
                    candidate.mediaId = mediaId;
                    candidate.uri = ContentUris.withAppendedId(collection, id);
                    candidate.name = cursor.getString(1) == null ? mediaId.replace(':', '-') : cursor.getString(1);
                    candidate.mime = cursor.getString(2) == null ? "application/octet-stream" : cursor.getString(2);
                    candidate.size = size;
                    candidate.dateAdded = cursor.getLong(4);
                    candidate.dateModified = cursor.isNull(5) ? 0 : cursor.getLong(5);
                    result.add(candidate);
                }
            } catch (SecurityException ignored) {
                // Permission withdrawn: nothing to back up until it is granted again.
            }
        }
        return result;
    }

    /** {count, bytes} of the media a configuration would back up now. */
    static long[] estimate(Context context, BackupSettings settings, Set<String> known) {
        long[] totals = new long[2];
        for (Candidate candidate : query(context, settings, 0, known, Integer.MAX_VALUE)) {
            totals[0]++;
            totals[1] += candidate.size;
        }
        return totals;
    }

    /** Whether any photo or video is readable (full or user-selected access). */
    static boolean hasAccess(Context context) {
        if (Build.VERSION.SDK_INT >= 33) {
            return fullAccess(context) || (Build.VERSION.SDK_INT >= 34 &&
                granted(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED));
        }
        return granted(context, Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    /** Whether the whole library is readable, as opposed to a user-selected subset. */
    static boolean fullAccess(Context context) {
        if (Build.VERSION.SDK_INT >= 33) {
            return granted(context, Manifest.permission.READ_MEDIA_IMAGES) ||
                granted(context, Manifest.permission.READ_MEDIA_VIDEO);
        }
        return granted(context, Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    private static boolean granted(Context context, String permission) {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED;
    }

    /** Excludes items still being written by another app (API 29+ exposes IS_PENDING). */
    private static String visibleOnly(String selection) {
        if (Build.VERSION.SDK_INT < 29) return selection;
        String pending = "is_pending = 0";
        return selection == null ? pending : "(" + selection + ") AND " + pending;
    }
}
