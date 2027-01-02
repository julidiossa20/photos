package dev.photos.starter.core;

import android.content.Context;
import java.io.File;

/** App-private folders. The outbox keeps pending uploads and is never treated as cache. */
public final class AppDirs {
    public static final long TEMP_MAX_AGE = 24 * 60 * 60_000L;

    private AppDirs() {}

    public static File outbox(Context context) {
        return dir(new File(context.getFilesDir(), "outbox"));
    }

    public static File share(Context context) {
        return dir(new File(context.getCacheDir(), "share"));
    }

    public static File update(Context context) {
        return dir(new File(context.getCacheDir(), "update"));
    }

    public static File work(Context context) {
        return dir(new File(context.getCacheDir(), "work"));
    }

    public static long sizeOf(File file) {
        if (file == null || !file.exists()) return 0;
        if (file.isFile()) return file.length();
        long total = 0;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) total += sizeOf(child);
        return total;
    }

    public static void delete(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.isDirectory() ? file.listFiles() : null;
        if (children != null) for (File child : children) delete(child);
        file.delete();
    }

    public static void deleteChildren(File directory) {
        File[] children = directory.listFiles();
        if (children != null) for (File child : children) delete(child);
    }

    /** Deletes direct children last modified before the age limit. */
    public static void deleteOlderThan(File directory, long maxAgeMillis) {
        File[] children = directory.listFiles();
        if (children == null) return;
        long limit = System.currentTimeMillis() - maxAgeMillis;
        for (File child : children) if (child.lastModified() < limit) delete(child);
    }

    private static File dir(File directory) {
        if (!directory.isDirectory()) directory.mkdirs();
        return directory;
    }
}
