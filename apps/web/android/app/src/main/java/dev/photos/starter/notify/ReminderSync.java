package dev.photos.starter.notify;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Http;
import dev.photos.starter.core.Instants;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.session.SessionStore;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Background reminder sync: reads the Home reminder feed with the native session and applies it through the same
 * diff store as the web-triggered sync. WorkManager decides the exact time (Doze, battery savers); there is no push.
 */
public final class ReminderSync {
    static final String PERIODIC = "reminders-periodic";
    static final String NOW = "reminders-now";
    private static final String PATH = "/api/v1/home/reminders";
    private static final int DAYS = 62;
    private static final String PREFS = "photos.reminders.sync";
    private static final String LAST_SYNC = "lastSyncAt";
    private static final String LAST_ATTEMPT = "lastAttemptAt";
    private static final String LAST_ERROR = "lastError";
    private static final String VERSION = "version";
    private static final ExecutorService SESSION_EVENTS = Executors.newSingleThreadExecutor();

    private ReminderSync() {}

    /** Keeps the periodic work queued (KEEP: an existing schedule is not reset). */
    public static void ensureScheduled(Context context) {
        PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(
            ReminderWorker.class,
            6,
            TimeUnit.HOURS,
            1,
            TimeUnit.HOURS
        )
            .setConstraints(networkConstraint())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
            .build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic);
    }

    public static void requestNow(Context context) {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(ReminderWorker.class)
            .setConstraints(networkConstraint())
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request);
    }

    /** App start, boot or update: schedules only when a server and a session exist. */
    public static void resumeIfSignedIn(Context context) {
        try {
            SessionStore store = SessionStore.get(context);
            if (store.getServer() != null && store.readToken() != null) ensureScheduled(context);
        } catch (Exception ignored) {
            // Unreadable session: the next sign-in schedules the sync again.
        }
    }

    /** A new sign-in may be another person: drop the previous reminders and fetch the new ones. */
    public static void onLogin(Context context) {
        Context app = context.getApplicationContext();
        SESSION_EVENTS.execute(() -> {
            clearState(app);
            ensureScheduled(app);
            requestNow(app);
        });
    }

    /** Logout or server change: no more syncs, alarms or shown reminders from the previous session. */
    public static void reset(Context context) {
        Context app = context.getApplicationContext();
        // Session events run in order, so a quick logout and sign-in never ends with the work cancelled.
        SESSION_EVENTS.execute(() -> {
            synchronized (ReminderSync.class) {
                // Inside the lock, so a sync that was running cannot re-enqueue the work afterwards.
                WorkManager work = WorkManager.getInstance(app);
                work.cancelUniqueWork(PERIODIC);
                work.cancelUniqueWork(NOW);
                clearState(app);
            }
        });
    }

    private static void clearState(Context context) {
        synchronized (ReminderSync.class) {
            Reminders.clearAll(context);
            prefs(context).edit().clear().apply();
        }
    }

    /** Fetches and applies the feed; returns the number of scheduled reminders. */
    public static synchronized int run(Context context) throws CodedException {
        SharedPreferences prefs = prefs(context);
        long now = System.currentTimeMillis();
        prefs.edit().putLong(LAST_ATTEMPT, now).apply();
        try {
            int count = fetchAndApply(context, now);
            prefs.edit().putLong(LAST_SYNC, System.currentTimeMillis()).remove(LAST_ERROR).apply();
            ensureScheduled(context);
            return count;
        } catch (CodedException error) {
            prefs.edit().putString(LAST_ERROR, error.getCode()).apply();
            throw error;
        }
    }

    public static JSObject status(Context context) {
        SharedPreferences prefs = prefs(context);
        long last = prefs.getLong(LAST_SYNC, 0);
        String error = prefs.getString(LAST_ERROR, null);
        return new JSObject()
            .put("lastSyncAt", last > 0 ? Instants.toIso(last) : JSONObject.NULL)
            .put("lastError", error == null ? JSONObject.NULL : error)
            .put("count", Reminders.count(context));
    }

    private static int fetchAndApply(Context context, long now) throws CodedException {
        SessionStore store = SessionStore.get(context);
        String origin = store.getServer();
        if (origin == null) throw new CodedException(NetErrors.AUTH, "Servidor no configurado");
        TimeZone zone = TimeZone.getDefault();
        String url = origin + PATH + "?today=" + ReminderPlan.today(now, zone) + "&days=" + DAYS;
        try {
            String token = store.getValidAccessToken();
            Response response = get(url, token);
            if (response.status == 401) {
                store.invalidateAccess(token);
                response = get(url, store.refresh().token);
            }
            if (response.status == 403) {
                // The account has no Home access (anymore): nothing to remind.
                applyFeed(context, new JSONArray(), now, zone);
                return 0;
            }
            if (response.status != 200) {
                throw new CodedException(NetErrors.forStatus(response.status), "No se pudieron leer los recordatorios");
            }
            JSONArray items = response.body.optJSONArray("items");
            if (items == null) throw new CodedException(NetErrors.INVALID, "Respuesta de recordatorios no válida");
            int count = applyFeed(context, items, now, zone);
            prefs(context).edit().putString(VERSION, response.body.optString("version", "")).apply();
            return count;
        } catch (IOException error) {
            throw new CodedException(NetErrors.pluginCode(error), "No se pudo contactar con el servidor", error);
        }
    }

    private static int applyFeed(Context context, JSONArray feed, long now, TimeZone zone) throws IOException {
        List<ReminderPlan.Item> items = new ArrayList<>();
        Set<String> keys = new HashSet<>();
        for (int index = 0; index < feed.length(); index++) {
            JSONObject entry = feed.optJSONObject(index);
            if (entry == null) continue;
            String key = entry.optString("id", "");
            keys.add(key);
            ReminderPlan.Item item = ReminderPlan.sanitize(
                key,
                entry.optString("category", ""),
                entry.optString("title", ""),
                entry.optString("body", ""),
                ReminderPlan.resolveFeedTime(entry.optString("fireAt", ""), entry.optBoolean("rollForward"), now, zone),
                Reminders.CATEGORIES
            );
            if (item != null) items.add(item);
        }
        return Reminders.apply(context, items, keys);
    }

    private static final class Response {
        final int status;
        final JSONObject body;

        Response(int status, JSONObject body) {
            this.status = status;
            this.body = body;
        }
    }

    private static Response get(String url, String token) throws IOException {
        HttpsURLConnection connection = Http.open(url, "GET", token);
        try {
            int status = connection.getResponseCode();
            return new Response(status, status == 200 ? Http.readJson(connection) : new JSONObject());
        } finally {
            connection.disconnect();
        }
    }

    private static Constraints networkConstraint() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
