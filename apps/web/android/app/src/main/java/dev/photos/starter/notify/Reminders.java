package dev.photos.starter.notify;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import dev.photos.starter.core.Instants;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Locally scheduled reminders (bills, documents, calendar). The web app sends the full set; it is persisted in
 * no-backup storage and re-armed after a reboot or an app update. Alarms are inexact, so no exact-alarm permission.
 */
public final class Reminders {
    static final String ACTION = "dev.photos.starter.action.REMINDER";
    private static final String FILE = "reminders.json";
    private static final int MAX_REMINDERS = 200;
    private static final long HORIZON = 400L * 24 * 60 * 60 * 1000;
    private static final List<String> CATEGORIES = Arrays.asList(Notifier.CATEGORIES);

    private Reminders() {}

    /** Replaces the scheduled set; invalid or past entries are skipped. Returns how many were scheduled. */
    public static synchronized int sync(Context context, JSONArray input) throws IOException {
        JSONArray current = load(context);
        for (int index = 0; index < current.length(); index++) {
            JSONObject reminder = current.optJSONObject(index);
            if (reminder != null) cancel(context, reminder.optString("key"));
        }
        JSONArray next = new JSONArray();
        long now = System.currentTimeMillis();
        for (int index = 0; input != null && index < input.length() && next.length() < MAX_REMINDERS; index++) {
            JSONObject reminder = sanitize(input.optJSONObject(index), now);
            if (reminder != null) next.put(reminder);
        }
        save(context, next);
        for (int index = 0; index < next.length(); index++) schedule(context, next.optJSONObject(index));
        return next.length();
    }

    /** Re-arms stored alarms after boot or update; past ones are dropped. */
    public static synchronized void rescheduleAll(Context context) {
        JSONArray current = load(context);
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (int index = 0; index < current.length(); index++) {
            JSONObject reminder = current.optJSONObject(index);
            if (reminder == null) continue;
            if (reminder.optLong("at") < now - 60_000L) continue;
            kept.put(reminder);
            schedule(context, reminder);
        }
        try {
            save(context, kept);
        } catch (IOException ignored) {
            // The alarms are armed; the stale entries are retried next time.
        }
    }

    /** Shows the reminder for the given key and forgets it. */
    static synchronized void fire(Context context, String key) {
        JSONArray current = load(context);
        JSONArray kept = new JSONArray();
        for (int index = 0; index < current.length(); index++) {
            JSONObject reminder = current.optJSONObject(index);
            if (reminder == null) continue;
            if (key.equals(reminder.optString("key"))) {
                Notifier.post(
                    context,
                    reminder.optString("category"),
                    notificationId(key),
                    reminder.optString("title"),
                    reminder.optString("body")
                );
            } else {
                kept.put(reminder);
            }
        }
        try {
            save(context, kept);
        } catch (IOException ignored) {
            // A stale entry is dropped by the next sync or reschedule.
        }
    }

    static String keyOf(Intent intent) {
        Uri data = intent.getData();
        return data == null ? null : data.getSchemeSpecificPart();
    }

    private static JSONObject sanitize(JSONObject input, long now) {
        if (input == null) return null;
        String key = input.optString("key", "").trim();
        String category = input.optString("category", "");
        String title = input.optString("title", "").trim();
        String body = input.optString("body", "").trim();
        long at = Instants.parse(input.opt("at"));
        if (key.isEmpty() || key.length() > 128 || !CATEGORIES.contains(category)) return null;
        if (title.isEmpty() || title.length() > 200 || body.length() > 1000) return null;
        if (at < now || at > now + HORIZON) return null;
        try {
            return new JSONObject()
                .put("key", key)
                .put("category", category)
                .put("title", title)
                .put("body", body)
                .put("at", at);
        } catch (JSONException error) {
            return null;
        }
    }

    private static void schedule(Context context, JSONObject reminder) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null || reminder == null) return;
        PendingIntent intent = pendingIntent(context, reminder.optString("key"), PendingIntent.FLAG_UPDATE_CURRENT);
        if (intent != null) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.optLong("at"), intent);
    }

    private static void cancel(Context context, String key) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent intent = pendingIntent(context, key, PendingIntent.FLAG_NO_CREATE);
        if (intent == null) return;
        if (alarms != null) alarms.cancel(intent);
        intent.cancel();
    }

    private static PendingIntent pendingIntent(Context context, String key, int flags) {
        Intent intent = new Intent(context, SystemReceiver.class)
            .setAction(ACTION)
            .setData(new Uri.Builder().scheme("photos-reminder").opaquePart(key).build());
        return PendingIntent.getBroadcast(context, 0, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int notificationId(String key) {
        return 100_000 + (key.hashCode() & 0x3fffffff) % 1_000_000;
    }

    private static JSONArray load(Context context) {
        File file = new File(context.getNoBackupFilesDir(), FILE);
        if (!file.isFile()) return new JSONArray();
        try (InputStream input = new FileInputStream(file)) {
            byte[] bytes = new byte[(int) Math.min(file.length(), 1024 * 1024)];
            int read = 0;
            while (read < bytes.length) {
                int count = input.read(bytes, read, bytes.length - read);
                if (count < 0) break;
                read += count;
            }
            return new JSONArray(new String(bytes, 0, read, StandardCharsets.UTF_8));
        } catch (IOException | JSONException error) {
            return new JSONArray();
        }
    }

    private static void save(Context context, JSONArray reminders) throws IOException {
        File file = new File(context.getNoBackupFilesDir(), FILE);
        File temp = new File(context.getNoBackupFilesDir(), FILE + ".tmp");
        try (OutputStream output = new FileOutputStream(temp)) {
            output.write(reminders.toString().getBytes(StandardCharsets.UTF_8));
        }
        if (!temp.renameTo(file)) throw new IOException("No se pudieron guardar los recordatorios");
    }
}
