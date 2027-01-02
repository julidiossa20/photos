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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Locally scheduled reminders (bills, documents, calendar). The web app and the background sync both send the full
 * set; it is diffed against the copy in no-backup storage, removed keys are cancelled and every kept alarm is re-armed
 * (same PendingIntent per key, so nothing is duplicated). Alarms are inexact, so no exact-alarm permission.
 */
public final class Reminders {
    static final String ACTION = "dev.photos.starter.action.REMINDER";
    private static final String FILE = "reminders.json";
    static final List<String> CATEGORIES = Arrays.asList(Notifier.BILLS, Notifier.DOCUMENTS, Notifier.CALENDAR);

    private Reminders() {}

    /** Web-triggered replacement of the set; invalid or past entries are skipped. Returns how many are scheduled. */
    public static int sync(Context context, JSONArray input) throws IOException {
        List<ReminderPlan.Item> items = new ArrayList<>();
        for (int index = 0; input != null && index < input.length(); index++) {
            JSONObject reminder = input.optJSONObject(index);
            if (reminder == null) continue;
            ReminderPlan.Item item = ReminderPlan.sanitize(
                reminder.optString("key", ""),
                reminder.optString("category", ""),
                reminder.optString("title", ""),
                reminder.optString("body", ""),
                Instants.parse(reminder.opt("at")),
                CATEGORIES
            );
            if (item != null) items.add(item);
        }
        return apply(context, items, null);
    }

    /**
     * Diffs and stores the set. When {@code authoritative} is given (the server feed), shown notifications whose key
     * is no longer listed (paid bill, moved date) are dismissed too.
     */
    static synchronized int apply(Context context, List<ReminderPlan.Item> items, Collection<String> authoritative)
        throws IOException {
        ReminderPlan.Result result = ReminderPlan.diff(load(context), items, System.currentTimeMillis());
        for (String key : result.removed) cancel(context, key);
        save(context, result.next);
        for (ReminderPlan.Item item : result.next) schedule(context, item);
        if (authoritative != null) Notifier.cancelRemindersExcept(context, authoritative);
        return result.next.size();
    }

    /** Re-arms stored alarms after boot or update; past ones are dropped. */
    public static synchronized void rescheduleAll(Context context) {
        List<ReminderPlan.Item> current = load(context);
        try {
            apply(context, current, null);
        } catch (IOException ignored) {
            // The alarms are armed; the stale entries are retried next time.
        }
    }

    /** Cancels every alarm, forgets the set and dismisses shown reminders (logout or server change). */
    public static synchronized void clearAll(Context context) {
        for (ReminderPlan.Item item : load(context)) cancel(context, item.key);
        new File(context.getNoBackupFilesDir(), FILE).delete();
        Notifier.cancelRemindersExcept(context, Collections.<String>emptySet());
    }

    static synchronized int count(Context context) {
        return load(context).size();
    }

    /** Shows the reminder for the given key and forgets it. */
    static synchronized void fire(Context context, String key) {
        List<ReminderPlan.Item> kept = new ArrayList<>();
        for (ReminderPlan.Item item : load(context)) {
            if (key.equals(item.key)) Notifier.postReminder(context, item.category, key, item.title, item.body);
            else kept.add(item);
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

    private static void schedule(Context context, ReminderPlan.Item item) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        PendingIntent intent = pendingIntent(context, item.key, PendingIntent.FLAG_UPDATE_CURRENT);
        if (intent != null) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.at, intent);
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

    private static List<ReminderPlan.Item> load(Context context) {
        List<ReminderPlan.Item> items = new ArrayList<>();
        File file = new File(context.getNoBackupFilesDir(), FILE);
        if (!file.isFile()) return items;
        try (InputStream input = new FileInputStream(file)) {
            byte[] bytes = new byte[(int) Math.min(file.length(), 1024 * 1024)];
            int read = 0;
            while (read < bytes.length) {
                int count = input.read(bytes, read, bytes.length - read);
                if (count < 0) break;
                read += count;
            }
            JSONArray stored = new JSONArray(new String(bytes, 0, read, StandardCharsets.UTF_8));
            for (int index = 0; index < stored.length(); index++) {
                JSONObject reminder = stored.optJSONObject(index);
                if (reminder == null) continue;
                ReminderPlan.Item item = ReminderPlan.sanitize(
                    reminder.optString("key", ""),
                    reminder.optString("category", ""),
                    reminder.optString("title", ""),
                    reminder.optString("body", ""),
                    reminder.optLong("at", -1),
                    CATEGORIES
                );
                if (item != null) items.add(item);
            }
        } catch (IOException | JSONException error) {
            items.clear();
        }
        return items;
    }

    private static void save(Context context, List<ReminderPlan.Item> items) throws IOException {
        JSONArray reminders = new JSONArray();
        try {
            for (ReminderPlan.Item item : items) {
                reminders.put(
                    new JSONObject()
                        .put("key", item.key)
                        .put("category", item.category)
                        .put("title", item.title)
                        .put("body", item.body)
                        .put("at", item.at)
                );
            }
        } catch (JSONException error) {
            throw new IOException("No se pudieron preparar los recordatorios", error);
        }
        File file = new File(context.getNoBackupFilesDir(), FILE);
        File temp = new File(context.getNoBackupFilesDir(), FILE + ".tmp");
        try (OutputStream output = new FileOutputStream(temp)) {
            output.write(reminders.toString().getBytes(StandardCharsets.UTF_8));
        }
        if (!temp.renameTo(file)) throw new IOException("No se pudieron guardar los recordatorios");
    }
}
