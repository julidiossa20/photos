package dev.photos.starter.backup;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.files.LocalFiles;
import dev.photos.starter.session.SessionStore;
import dev.photos.starter.transfer.TransferQueue;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/** Automatic photo and video backup settings; the work itself runs in {@link BackupWorker}. */
@CapacitorPlugin(
    name = "PhotosBackup",
    permissions = {
        @Permission(
            alias = PhotosBackupPlugin.MEDIA,
            strings = { Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO }
        ),
        @Permission(alias = PhotosBackupPlugin.SELECTED, strings = { Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED }),
        @Permission(alias = PhotosBackupPlugin.STORAGE, strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
        @Permission(alias = PhotosBackupPlugin.LOCATION, strings = { Manifest.permission.ACCESS_MEDIA_LOCATION }),
    }
)
public class PhotosBackupPlugin extends Plugin {
    static final String MEDIA = "media";
    static final String SELECTED = "selected";
    static final String STORAGE = "storage";
    static final String LOCATION = "location";

    @PluginMethod
    public void getStatus(PluginCall call) {
        BackupSettings settings = BackupSettings.load(getContext());
        long[] counts = TransferQueue.get(getContext()).backupCounts(SessionStore.get(getContext()).getServer());
        JSObject result = settings.toJson();
        result.put(
            "counts",
            new JSObject()
                .put("backedUp", counts[0])
                .put("pending", Math.max(0, counts[1] - counts[2]))
                .put("failed", counts[2])
        );
        call.resolve(result);
    }

    @PluginMethod
    public void listFolders(PluginCall call) {
        JSArray folders = new JSArray();
        for (MediaCandidates.FolderCount folder : MediaCandidates.folders(getContext())) {
            folders.put(new JSObject().put("id", folder.id).put("name", folder.name).put("count", folder.count));
        }
        call.resolve(new JSObject().put("folders", folders));
    }

    @PluginMethod
    public void estimate(PluginCall call) {
        BackupSettings settings = fromCall(call, new BackupSettings());
        long[] totals = new long[2];
        if (settings.includeExisting) {
            String origin = SessionStore.get(getContext()).getServer();
            Set<String> known = origin == null
                ? Collections.<String>emptySet()
                : TransferQueue.get(getContext()).knownMedia(origin);
            totals = MediaCandidates.estimate(getContext(), settings, known);
        }
        call.resolve(new JSObject().put("count", totals[0]).put("bytes", totals[1]));
    }

    @PluginMethod
    public void configure(PluginCall call) {
        BackupSettings previous = BackupSettings.load(getContext());
        BackupSettings next = fromCall(call, BackupSettings.load(getContext()));
        next.enabled = call.getBoolean("enabled", false);
        String origin = SessionStore.get(getContext()).getServer();
        if (next.enabled && origin == null) {
            call.reject("Conecta primero un servidor", NetErrors.INVALID);
            return;
        }
        if (next.enabled && !MediaCandidates.hasAccess(getContext())) {
            call.reject("Permite el acceso a fotos y vídeos", NetErrors.PERMISSION_DENIED);
            return;
        }
        long nowSeconds = System.currentTimeMillis() / 1000L;
        if (next.enabled && !previous.enabled) next.watermark = next.includeExisting ? 0 : nowSeconds;
        else if (next.enabled && next.includeExisting && !previous.includeExisting) next.watermark = 0;
        next.save(getContext());
        TransferQueue queue = TransferQueue.get(getContext());
        if (!next.enabled) queue.dropBackupPending(origin);
        BackupScheduler.apply(getContext(), next);
        if (next.enabled) {
            queue.rescheduleBackup();
            BackupScheduler.runNow(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        if (!BackupSettings.load(getContext()).enabled) {
            call.reject("La copia de seguridad está desactivada", NetErrors.UNAVAILABLE);
            return;
        }
        BackupScheduler.runNow(getContext());
        call.resolve();
    }

    @Override
    @PluginMethod
    public void requestPermissions(PluginCall call) {
        boolean full = MediaCandidates.fullAccess(getContext());
        // Without photo location access Android removes GPS data from the files read for upload.
        boolean location = Build.VERSION.SDK_INT >= 29 && !LocalFiles.hasMediaLocation(getContext());
        if (full && !location) {
            mediaPermission(call);
            return;
        }
        List<String> aliases = new ArrayList<>();
        if (!full) {
            if (Build.VERSION.SDK_INT >= 34) aliases.addAll(Arrays.asList(MEDIA, SELECTED));
            else if (Build.VERSION.SDK_INT >= 33) aliases.add(MEDIA);
            else aliases.add(STORAGE);
        }
        if (location) aliases.add(LOCATION);
        requestPermissionForAliases(aliases.toArray(new String[0]), call, "mediaPermission");
    }

    @PermissionCallback
    private void mediaPermission(PluginCall call) {
        boolean full = MediaCandidates.fullAccess(getContext());
        boolean partial = !full && MediaCandidates.hasAccess(getContext());
        call.resolve(
            new JSObject()
                .put("granted", full || partial)
                .put("partial", partial)
                .put("location", Build.VERSION.SDK_INT < 29 || LocalFiles.hasMediaLocation(getContext()))
        );
    }

    /** Reads the backup fields present in the call over the given defaults. */
    private static BackupSettings fromCall(PluginCall call, BackupSettings base) {
        base.photos = call.getBoolean("photos", base.photos);
        base.videos = call.getBoolean("videos", base.videos);
        base.wifiOnly = call.getBoolean("wifiOnly", base.wifiOnly);
        base.chargingOnly = call.getBoolean("chargingOnly", base.chargingOnly);
        base.includeExisting = call.getBoolean("includeExisting", base.includeExisting);
        JSArray folders = call.getArray("folders");
        if (folders != null) {
            List<BackupSettings.Folder> parsed = BackupSettings.parseFolders(folders.toString());
            base.folders = parsed;
        }
        return base;
    }
}
