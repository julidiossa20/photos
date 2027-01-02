package dev.photos.starter.transfer;

import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.NetErrors;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** JS facade of the persistent upload queue; uploads keep running in WorkManager when the WebView is gone. */
@CapacitorPlugin(name = "PhotosTransfer")
public class PhotosTransferPlugin extends Plugin {
    private static final List<String> TARGETS = Arrays.asList("media", "document");
    private static final List<String> SOURCES = Arrays.asList("manual", "backup", "share", "capture");
    private static final List<String> LINKS = Arrays.asList("bill", "movement");
    private static final Pattern UUID_PATTERN = Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    private static final int MAX_ITEMS = 500;
    private static volatile WeakReference<PhotosTransferPlugin> active = new WeakReference<>(null);

    @Override
    public void load() {
        active = new WeakReference<>(this);
        final TransferQueue queue = TransferQueue.get(getContext());
        Background.run(queue::recover);
    }

    static void emitProgress(String id, long bytesSent, long size, String status, double speedBps) {
        PhotosTransferPlugin plugin = active.get();
        if (plugin == null) return;
        JSObject data = new JSObject()
            .put("id", id)
            .put("bytesSent", bytesSent)
            .put("size", size)
            .put("status", status)
            .put("speedBps", Math.round(speedBps));
        plugin.notifyListeners("transferProgress", data);
    }

    static void emitChanged() {
        PhotosTransferPlugin plugin = active.get();
        if (plugin != null) plugin.notifyListeners("transferChanged", new JSObject());
    }

    @PluginMethod
    public void enqueue(PluginCall call) {
        JSArray items = call.getArray("items");
        if (items == null || items.length() == 0 || items.length() > MAX_ITEMS) {
            call.reject("Indica entre 1 y " + MAX_ITEMS + " archivos", NetErrors.INVALID);
            return;
        }
        List<TransferQueue.NewItem> requests = new ArrayList<>();
        for (int index = 0; index < items.length(); index++) {
            TransferQueue.NewItem item = parse(items.optJSONObject(index));
            if (item == null) {
                call.reject("Archivo " + (index + 1) + " no válido", NetErrors.INVALID);
                return;
            }
            requests.add(item);
        }
        JSArray ids = new JSArray(TransferQueue.get(getContext()).enqueue(requests));
        call.resolve(new JSObject().put("ids", ids));
    }

    @PluginMethod
    public void list(PluginCall call) {
        call.resolve(TransferQueue.get(getContext()).list());
    }

    @PluginMethod
    public void pause(PluginCall call) {
        TransferQueue.get(getContext()).pause();
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        TransferQueue.get(getContext()).resume();
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        if (id == null) {
            call.reject("Falta el identificador", NetErrors.INVALID);
            return;
        }
        TransferQueue queue = TransferQueue.get(getContext());
        final Transfer cancelled = queue.cancel(id);
        if (cancelled == null) {
            call.reject("Transferencia no encontrada", NetErrors.NOT_FOUND);
            return;
        }
        call.resolve();
        if (cancelled.sessionId != null) {
            final ResumableUploader uploader = new ResumableUploader(getContext(), queue);
            Background.run(() -> uploader.discard(cancelled.sessionId));
        }
    }

    @PluginMethod
    public void retry(PluginCall call) {
        TransferQueue.get(getContext()).retry(call.getString("id"));
        call.resolve();
    }

    @PluginMethod
    public void clearFinished(PluginCall call) {
        TransferQueue.get(getContext()).clearFinished();
        call.resolve();
    }

    @PluginMethod
    public void setConstraints(PluginCall call) {
        TransferQueue.get(getContext()).setConstraints(
            call.getBoolean("wifiOnly", false),
            call.getBoolean("chargingOnly", false)
        );
        call.resolve();
    }

    private static TransferQueue.NewItem parse(JSONObject json) {
        if (json == null) return null;
        TransferQueue.NewItem item = new TransferQueue.NewItem();
        item.uri = json.optString("uri", "");
        item.name = json.optString("name", "").trim();
        item.mime = json.optString("mimeType", "").trim();
        item.size = json.optLong("size", 0);
        item.target = json.optString("target", "");
        item.source = json.optString("source", "manual");
        JSONObject link = json.optJSONObject("link");
        if (link != null) {
            item.linkKind = link.optString("kind", "");
            item.linkId = link.optString("id", "").toLowerCase();
        }
        Uri uri = Uri.parse(item.uri);
        boolean valid = "content".equals(uri.getScheme()) &&
            !item.name.isEmpty() && item.name.length() <= 255 &&
            !item.mime.isEmpty() && item.mime.length() <= 160 &&
            item.size > 0 &&
            TARGETS.contains(item.target) &&
            SOURCES.contains(item.source) &&
            (link == null || ("document".equals(item.target) && LINKS.contains(item.linkKind) &&
                UUID_PATTERN.matcher(item.linkId).matches()));
        return valid ? item : null;
    }
}
