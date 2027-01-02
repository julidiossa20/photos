package dev.photos.starter.files;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import dev.photos.starter.core.AppDirs;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.UUID;

/** Describes content URIs and manages files the app itself creates for upload (the outbox). */
public final class LocalFiles {
    private LocalFiles() {}

    public static String authority(Context context) {
        return context.getPackageName() + ".fileprovider";
    }

    public static Uri providerUri(Context context, File file) {
        return FileProvider.getUriForFile(context, authority(context), file);
    }

    /** A new empty outbox file; each lives in its own folder so the display name stays readable. */
    public static File newOutboxFile(Context context, String name) {
        File folder = new File(AppDirs.outbox(context), UUID.randomUUID().toString());
        folder.mkdirs();
        return new File(folder, safeName(name, "archivo"));
    }

    public static File newShareFile(Context context, String name) {
        File folder = new File(AppDirs.share(context), UUID.randomUUID().toString());
        folder.mkdirs();
        return new File(folder, safeName(name, "archivo"));
    }

    /** Whether the URI points into the outbox, so it can be removed after upload or cancellation. */
    public static File outboxFile(Context context, Uri uri) {
        if (uri == null || !authority(context).equals(uri.getAuthority())) return null;
        String path = uri.getPath();
        if (path == null || !path.startsWith("/outbox/")) return null;
        try {
            File file = new File(AppDirs.outbox(context), path.substring("/outbox/".length())).getCanonicalFile();
            File root = AppDirs.outbox(context).getCanonicalFile();
            return file.getPath().startsWith(root.getPath() + File.separator) ? file : null;
        } catch (IOException error) {
            return null;
        }
    }

    public static void deleteOutboxFile(Context context, Uri uri) {
        File file = outboxFile(context, uri);
        if (file == null) return;
        File folder = file.getParentFile();
        AppDirs.delete(file);
        if (folder != null && !folder.equals(AppDirs.outbox(context))) folder.delete();
    }

    /** Copies readable content (for example a temporary share grant) into the outbox. */
    public static Uri copyToOutbox(Context context, Uri source, String name) throws IOException {
        File target = newOutboxFile(context, name);
        try (InputStream input = open(context, source); OutputStream output = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = input.read(buffer)) != -1; ) output.write(buffer, 0, read);
        } catch (IOException | RuntimeException error) {
            deleteOutboxFile(context, providerUri(context, target));
            throw error;
        }
        return providerUri(context, target);
    }

    /**
     * Opens content for reading. Gallery items are read unredacted when the person allowed
     * access to photo locations, so uploads keep their GPS metadata; otherwise Android's
     * redacted copy is used. Every read (size, outbox copy, upload) goes through here.
     */
    public static InputStream open(Context context, Uri uri) throws IOException {
        return openSource(context, uri).input;
    }

    /** An open stream and whether it carries the unredacted original. */
    public static final class Source {
        public final InputStream input;
        public final boolean original;

        Source(InputStream input, boolean original) {
            this.input = input;
            this.original = original;
        }
    }

    public static Source openSource(Context context, Uri uri) throws IOException {
        if (Build.VERSION.SDK_INT >= 29 && wantsOriginal(context, uri)) {
            try {
                InputStream input = context.getContentResolver().openInputStream(MediaStore.setRequireOriginal(uri));
                if (input != null) return new Source(input, true);
            } catch (SecurityException | UnsupportedOperationException error) {
                // The provider refuses unredacted access; the regular copy below is still valid.
            }
        }
        InputStream input = context.getContentResolver().openInputStream(uri);
        if (input == null) throw new IOException("Unreadable content");
        return new Source(input, false);
    }

    public static boolean hasMediaLocation(Context context) {
        return Build.VERSION.SDK_INT >= 29 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_MEDIA_LOCATION) ==
            PackageManager.PERMISSION_GRANTED;
    }

    private static boolean wantsOriginal(Context context, Uri uri) {
        return MediaStore.AUTHORITY.equals(uri.getAuthority()) && hasMediaLocation(context);
    }

    /** Builds the shared File shape {uri, name, mimeType, size, lastModified?} without reading content. */
    public static JSObject describe(Context context, Uri uri) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        String name = null;
        long size = -1;
        long lastModified = -1;
        try (Cursor cursor = resolver.query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                name = string(cursor, OpenableColumns.DISPLAY_NAME);
                size = number(cursor, OpenableColumns.SIZE, -1);
                lastModified = number(cursor, "last_modified", -1);
                if (lastModified <= 0) {
                    long seconds = number(cursor, "date_modified", -1);
                    if (seconds > 0) lastModified = seconds * 1000L;
                }
            }
        } catch (SecurityException error) {
            throw new IOException("Permission revoked", error);
        } catch (RuntimeException ignored) {
            // Some providers reject full projections; the fallbacks below still describe the file.
        }
        if (name == null || name.isEmpty()) name = uri.getLastPathSegment() == null ? "archivo" : uri.getLastPathSegment();
        if (size < 0) size = countBytes(context, uri);
        String mime = resolver.getType(uri);
        if (mime == null) mime = mimeFromName(name);
        JSObject file = new JSObject()
            .put("uri", uri.toString())
            .put("name", name)
            .put("mimeType", mime)
            .put("size", size);
        if (lastModified > 0) file.put("lastModified", lastModified);
        return file;
    }

    public static String mimeFromName(String name) {
        int dot = name.lastIndexOf('.');
        String type = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(
            name.substring(dot + 1).toLowerCase(Locale.ROOT)
        );
        return type == null ? "application/octet-stream" : type;
    }

    /** Removes path separators and control characters and limits the length, keeping the extension. */
    public static String safeName(String name, String fallback) {
        String clean = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        while (clean.startsWith(".")) clean = clean.substring(1);
        if (clean.isEmpty()) clean = fallback;
        if (clean.length() > 120) {
            int dot = clean.lastIndexOf('.');
            String extension = dot > 0 && clean.length() - dot <= 10 ? clean.substring(dot) : "";
            clean = clean.substring(0, 120 - extension.length()) + extension;
        }
        return clean;
    }

    private static long countBytes(Context context, Uri uri) throws IOException {
        long total = 0;
        try (InputStream input = open(context, uri)) {
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = input.read(buffer)) != -1; ) total += read;
        } catch (SecurityException error) {
            throw new IOException("Permission revoked", error);
        }
        return total;
    }

    private static String string(Cursor cursor, String column) {
        int index = cursor.getColumnIndex(column);
        return index < 0 || cursor.isNull(index) ? null : cursor.getString(index);
    }

    private static long number(Cursor cursor, String column, long fallback) {
        int index = cursor.getColumnIndex(column);
        if (index < 0 || cursor.isNull(index)) return fallback;
        try {
            return cursor.getLong(index);
        } catch (RuntimeException error) {
            return fallback;
        }
    }
}
