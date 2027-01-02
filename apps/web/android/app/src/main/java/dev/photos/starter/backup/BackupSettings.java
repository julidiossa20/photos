package dev.photos.starter.backup;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Automatic backup preferences; disabled by default and reset whenever the server changes. */
public final class BackupSettings {
    public static final String MEDIA_DONE = "done";
    public static final String MEDIA_QUEUED = "queued";
    public static final String MEDIA_REJECTED = "rejected";
    private static final String PREFS = "photos.backup";

    /** A MediaStore bucket chosen by the user. */
    public static final class Folder {
        public final String id;
        public final String name;

        public Folder(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    public boolean enabled;
    public boolean photos = true;
    public boolean videos;
    public boolean wifiOnly = true;
    public boolean chargingOnly;
    public boolean includeExisting;
    public List<Folder> folders = new ArrayList<>();
    /** MediaStore DATE_ADDED (seconds) from which new media are considered. */
    public long watermark;
    public long lastSyncAt;

    public static BackupSettings load(Context context) {
        SharedPreferences prefs = prefs(context);
        BackupSettings settings = new BackupSettings();
        settings.enabled = prefs.getBoolean("enabled", false);
        settings.photos = prefs.getBoolean("photos", true);
        settings.videos = prefs.getBoolean("videos", false);
        settings.wifiOnly = prefs.getBoolean("wifiOnly", true);
        settings.chargingOnly = prefs.getBoolean("chargingOnly", false);
        settings.includeExisting = prefs.getBoolean("includeExisting", false);
        settings.watermark = prefs.getLong("watermark", 0);
        settings.lastSyncAt = prefs.getLong("lastSyncAt", 0);
        settings.folders = parseFolders(prefs.getString("folders", "[]"));
        return settings;
    }

    public void save(Context context) {
        JSONArray list = new JSONArray();
        for (Folder folder : folders) {
            JSONObject item = new JSONObject();
            try {
                item.put("id", folder.id).put("name", folder.name);
            } catch (JSONException error) {
                continue;
            }
            list.put(item);
        }
        prefs(context)
            .edit()
            .putBoolean("enabled", enabled)
            .putBoolean("photos", photos)
            .putBoolean("videos", videos)
            .putBoolean("wifiOnly", wifiOnly)
            .putBoolean("chargingOnly", chargingOnly)
            .putBoolean("includeExisting", includeExisting)
            .putLong("watermark", watermark)
            .putLong("lastSyncAt", lastSyncAt)
            .putString("folders", list.toString())
            .commit();
    }

    public JSObject toJson() {
        JSArray list = new JSArray();
        for (Folder folder : folders) list.put(new JSObject().put("id", folder.id).put("name", folder.name));
        JSObject result = new JSObject()
            .put("enabled", enabled)
            .put("photos", photos)
            .put("videos", videos)
            .put("wifiOnly", wifiOnly)
            .put("chargingOnly", chargingOnly)
            .put("includeExisting", includeExisting)
            .put("folders", list);
        if (lastSyncAt > 0) result.put("lastSyncAt", lastSyncAt);
        else result.put("lastSyncAt", JSONObject.NULL);
        return result;
    }

    public List<String> folderIds() {
        List<String> ids = new ArrayList<>();
        for (Folder folder : folders) ids.add(folder.id);
        return ids;
    }

    /** Persists only the scan progress so a concurrent configure() is not overwritten. */
    public static void recordScan(Context context, long watermark, long lastSyncAt) {
        prefs(context).edit().putLong("watermark", watermark).putLong("lastSyncAt", lastSyncAt).commit();
    }

    /** Backup consent belongs to one server: a new server starts disabled with a fresh watermark. */
    public static void resetForServerChange(Context context, String previousOrigin) {
        BackupSettings settings = load(context);
        settings.enabled = false;
        settings.watermark = 0;
        settings.lastSyncAt = 0;
        settings.save(context);
        BackupScheduler.apply(context, settings);
    }

    public static List<Folder> parseFolders(String json) {
        List<Folder> result = new ArrayList<>();
        try {
            JSONArray list = new JSONArray(json);
            for (int index = 0; index < list.length() && index < 200; index++) {
                JSONObject item = list.optJSONObject(index);
                if (item == null) continue;
                String id = item.optString("id", "").trim();
                if (id.isEmpty() || id.length() > 64) continue;
                result.add(new Folder(id, item.optString("name", id)));
            }
        } catch (JSONException ignored) {
            // Corrupt or missing list means every folder.
        }
        return result;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
