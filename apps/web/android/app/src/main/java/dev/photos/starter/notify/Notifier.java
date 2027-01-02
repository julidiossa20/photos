package dev.photos.starter.notify;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import dev.photos.starter.MainActivity;
import dev.photos.starter.R;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/** Notification channels, per-category preferences and posting that never leaks details on the lock screen. */
public final class Notifier {
    public static final String UPLOADS = "uploads";
    public static final String BACKUP = "backup";
    public static final String BILLS = "bills";
    public static final String DOCUMENTS = "documents";
    public static final String CALENDAR = "calendar";
    public static final String UPDATES = "updates";
    public static final String PROGRESS = "transfer_progress";
    public static final String[] CATEGORIES = { UPLOADS, BACKUP, BILLS, DOCUMENTS, CALENDAR, UPDATES };
    private static final String[] NAMES = {
        "Subidas", "Copia de seguridad", "Facturas", "Documentos", "Calendario", "Actualizaciones"
    };
    private static final String PREFS = "photos.notifications";
    private static final String REMINDER_TAG = "photos-reminder:";

    private Notifier() {}

    public static void ensureChannels(Context context) {
        List<NotificationChannelCompat> channels = new ArrayList<>();
        for (int index = 0; index < CATEGORIES.length; index++) {
            channels.add(
                new NotificationChannelCompat.Builder(CATEGORIES[index], NotificationManagerCompat.IMPORTANCE_DEFAULT)
                    .setName(NAMES[index])
                    .build()
            );
        }
        channels.add(
            new NotificationChannelCompat.Builder(PROGRESS, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName("Transferencias en curso")
                .setShowBadge(false)
                .build()
        );
        NotificationManagerCompat.from(context).createNotificationChannelsCompat(channels);
    }

    public static boolean hasPermission(Context context) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED) return false;
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    public static boolean isEnabled(Context context, String category) {
        return prefs(context).getBoolean(category, true);
    }

    /** Stores the categories present in the object; absent keys keep their previous value. */
    public static void setCategories(Context context, JSObject categories) {
        SharedPreferences.Editor editor = prefs(context).edit();
        for (String category : CATEGORIES) {
            if (categories.has(category)) editor.putBoolean(category, categories.optBoolean(category, true));
        }
        editor.apply();
    }

    public static JSObject getCategories(Context context) {
        JSObject result = new JSObject();
        for (String category : CATEGORIES) result.put(category, isEnabled(context, category));
        return result;
    }

    /** Posts a private notification; reminders get a generic public version for the lock screen. */
    public static void post(Context context, String category, int id, String title, String body) {
        post(context, category, null, id, title, body);
    }

    /** Reminders are tagged with their key so a later sync can dismiss the ones that no longer apply. */
    static void postReminder(Context context, String category, String key, String title, String body) {
        post(context, category, REMINDER_TAG + key, ReminderPlan.notificationId(key), title, body);
    }

    /** Dismisses shown reminders whose key is not listed; other notifications (uploads, backup) are kept. */
    static void cancelRemindersExcept(Context context, Collection<String> keys) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        StatusBarNotification[] active;
        try {
            active = manager.getActiveNotifications();
        } catch (RuntimeException error) {
            return;
        }
        for (StatusBarNotification shown : active) {
            String tag = shown.getTag();
            if (tag == null || !tag.startsWith(REMINDER_TAG)) continue;
            if (!keys.contains(tag.substring(REMINDER_TAG.length()))) manager.cancel(tag, shown.getId());
        }
    }

    private static void post(Context context, String category, String tag, int id, String title, String body) {
        if (!isEnabled(context, category) || !hasPermission(context)) return;
        ensureChannels(context);
        boolean reminder = BILLS.equals(category) || DOCUMENTS.equals(category) || CALENDAR.equals(category);
        // Each installed instance shows its own name (ANDROID_APP_NAME).
        String appName = context.getString(R.string.app_name);
        Notification publicVersion = new NotificationCompat.Builder(context, category)
            .setSmallIcon(R.drawable.ic_stat_photos)
            .setContentTitle(appName)
            .setContentText(reminder ? "Tienes un recordatorio de " + appName : appName + " tiene una novedad")
            .build();
        Notification notification = new NotificationCompat.Builder(context, category)
            .setSmallIcon(R.drawable.ic_stat_photos)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openApp(context, id))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .build();
        try {
            NotificationManagerCompat.from(context).notify(tag, id, notification);
        } catch (SecurityException ignored) {
            // Permission revoked between the check and the call.
        }
    }

    /** Ongoing notification required while uploads run as a foreground service. */
    public static Notification progress(Context context, String title, long done, long total) {
        ensureChannels(context);
        int percent = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
        return new NotificationCompat.Builder(context, PROGRESS)
            .setSmallIcon(R.drawable.ic_stat_photos)
            .setContentTitle(title)
            .setContentText(percent + " %")
            .setProgress(100, percent, total <= 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openApp(context, 0))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build();
    }

    public static PendingIntent openApp(Context context, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
