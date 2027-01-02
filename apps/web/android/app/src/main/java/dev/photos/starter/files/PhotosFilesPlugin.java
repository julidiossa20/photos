package dev.photos.starter.files;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ext.SdkExtensions;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import dev.photos.starter.core.AppDirs;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import dev.photos.starter.session.SessionStore;
import dev.photos.starter.transfer.TransferQueue;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@CapacitorPlugin(name = "PhotosFiles")
public class PhotosFilesPlugin extends Plugin {
    private static final int MAX_PICK = 100;
    private static final String CAPTURE_PATH = "_capturePath";
    private static final List<JSObject> pendingShared = new ArrayList<>();

    @Override
    public void load() {
        Context context = getContext();
        Background.run(() -> {
            AppDirs.deleteOlderThan(AppDirs.share(context), AppDirs.TEMP_MAX_AGE);
            AppDirs.deleteChildren(AppDirs.work(context));
            cleanOutbox(context);
        });
        // A share that cold-starts the app arrives as the launch intent, not through onNewIntent.
        if (getActivity() != null) handleOnNewIntent(getActivity().getIntent());
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        boolean multiple = Boolean.TRUE.equals(call.getBoolean("multiple", false));
        String types = call.getString("types", "all");
        Intent intent;
        if (photoPickerAvailable()) {
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if (multiple) intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, pickLimit());
            if ("images".equals(types)) intent.setType("image/*");
            else if ("videos".equals(types)) intent.setType("video/*");
        } else {
            intent = openDocument(multiple);
            if ("images".equals(types)) intent.setType("image/*");
            else if ("videos".equals(types)) intent.setType("video/*");
            else intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*" });
        }
        launch(call, intent, "pickResult");
    }

    @PluginMethod
    public void pickDocuments(PluginCall call) {
        Intent intent = openDocument(Boolean.TRUE.equals(call.getBoolean("multiple", false)));
        JSArray mimeTypes = call.getArray("mimeTypes", null);
        if (mimeTypes != null && mimeTypes.length() > 0) {
            String[] types = new String[mimeTypes.length()];
            for (int i = 0; i < types.length; i++) types[i] = mimeTypes.optString(i, "*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
        }
        launch(call, intent, "pickResult");
    }

    @PluginMethod
    public void capturePhoto(PluginCall call) {
        capture(call, "captureResult");
    }

    /** One page per call; the web flow calls it repeatedly and then builds the PDF. */
    @PluginMethod
    public void scanPages(PluginCall call) {
        capture(call, "scanResult");
    }

    @PluginMethod
    public void buildPdf(PluginCall call) {
        JSArray pages = call.getArray("pages", null);
        if (pages == null || pages.length() == 0) {
            call.reject("No hay páginas", NetErrors.INVALID);
            return;
        }
        List<Uri> uris = new ArrayList<>();
        for (int i = 0; i < pages.length(); i++) {
            String uri = pages.optString(i, "");
            if (!uri.startsWith("content://")) {
                call.reject("Página no válida", NetErrors.INVALID);
                return;
            }
            uris.add(Uri.parse(uri));
        }
        String name = LocalFiles.safeName(call.getString("fileName"), "documento");
        String fileName = name.toLowerCase(Locale.ROOT).endsWith(".pdf") ? name : name + ".pdf";
        Context context = getContext();
        Background.run(() -> {
            try {
                File pdf = PdfBuilder.build(context, uris, fileName);
                call.resolve(new JSObject().put("file", LocalFiles.describe(context, LocalFiles.providerUri(context, pdf))));
            } catch (OutOfMemoryError error) {
                call.reject("La imagen es demasiado grande", NetErrors.UNAVAILABLE);
            } catch (SecurityException error) {
                call.reject("Sin acceso a una página", NetErrors.NOT_FOUND);
            } catch (IOException error) {
                call.reject("No se pudo crear el PDF", NetErrors.classify(error).equals(NetErrors.STORAGE_FULL)
                    ? NetErrors.STORAGE_FULL : NetErrors.INVALID);
            }
        });
    }

    @PluginMethod
    public void getSharedFiles(PluginCall call) {
        JSArray files = new JSArray();
        synchronized (pendingShared) {
            for (JSObject file : pendingShared) files.put(file);
            pendingShared.clear();
        }
        call.resolve(new JSObject().put("files", files));
    }

    @PluginMethod
    public void download(PluginCall call) {
        String requested = call.getString("url");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String fileName = LocalFiles.safeName(call.getString("fileName"), "descarga");
        boolean authenticated = Boolean.TRUE.equals(call.getBoolean("authenticated", false));
        Context context = getContext();
        Background.run(() -> {
            try {
                String url = Downloader.resolve(context, requested);
                Uri uri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? downloadToMediaStore(context, url, fileName, mimeType, authenticated, requested)
                    : downloadToAppFolder(context, url, fileName, authenticated, requested);
                call.resolve(new JSObject().put("uri", uri.toString()));
            } catch (CodedException error) {
                call.reject(error.getMessage(), error.getCode());
            }
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        Uri uri = contentUri(call);
        if (uri == null) return;
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, call.getString("mimeType", "*/*"))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startExternal(call, intent);
    }

    @PluginMethod
    public void share(PluginCall call) {
        Uri uri = contentUri(call);
        if (uri == null) return;
        startExternal(call, shareIntent(uri, call.getString("mimeType", "*/*")));
    }

    @PluginMethod
    public void shareRemote(PluginCall call) {
        String requested = call.getString("url");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String fileName = LocalFiles.safeName(call.getString("fileName"), "archivo");
        Context context = getContext();
        Background.run(() -> {
            AppDirs.deleteOlderThan(AppDirs.share(context), AppDirs.TEMP_MAX_AGE);
            File target = LocalFiles.newShareFile(context, fileName);
            try {
                String url = Downloader.resolve(context, requested);
                boolean authenticated = Origins.sameOrigin(url, SessionStore.get(context).getServer());
                try (OutputStream output = new FileOutputStream(target)) {
                    Downloader.fetch(context, url, authenticated, output, progress(requested));
                }
                Uri uri = LocalFiles.providerUri(context, target);
                getActivity().runOnUiThread(() -> startExternal(call, shareIntent(uri, mimeType)));
            } catch (CodedException error) {
                AppDirs.delete(target.getParentFile());
                call.reject(error.getMessage(), error.getCode());
            } catch (IOException error) {
                AppDirs.delete(target.getParentFile());
                call.reject("No se pudo preparar el archivo", NetErrors.classify(error).equals(NetErrors.STORAGE_FULL)
                    ? NetErrors.STORAGE_FULL : NetErrors.UNAVAILABLE);
            }
        });
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        getBridge().releaseCall(call);
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("Selección cancelada", NetErrors.CANCELLED);
            return;
        }
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        else if (data.getData() != null) uris.add(data.getData());
        Context context = getContext();
        Background.run(() -> {
            JSArray files = new JSArray();
            for (Uri uri : uris) {
                if (uri == null) continue;
                persist(context, uri);
                try {
                    files.put(LocalFiles.describe(context, uri));
                } catch (IOException error) {
                    // Skip items the provider no longer serves.
                }
            }
            call.resolve(new JSObject().put("files", files));
        });
    }

    @ActivityCallback
    private void captureResult(PluginCall call, ActivityResult result) {
        finishCapture(call, result, false);
    }

    @ActivityCallback
    private void scanResult(PluginCall call, ActivityResult result) {
        finishCapture(call, result, true);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        List<Uri> uris = sharedUris(intent);
        // Consume the share so recreating the activity does not import it twice.
        intent.setAction(Intent.ACTION_MAIN);
        if (uris.isEmpty()) return;
        Context context = getContext();
        Background.run(() -> {
            List<JSObject> copies = new ArrayList<>();
            for (Uri uri : uris) {
                try {
                    // Share grants end with the activity, so the content is copied into the outbox first.
                    JSObject source = LocalFiles.describe(context, uri);
                    Uri copy = LocalFiles.copyToOutbox(context, uri, source.getString("name"));
                    JSObject file = LocalFiles.describe(context, copy);
                    String mime = source.getString("mimeType");
                    if (mime != null) file.put("mimeType", mime);
                    copies.add(file);
                } catch (IOException | SecurityException error) {
                    // Unreadable items are skipped; the rest are still offered.
                }
            }
            if (copies.isEmpty()) return;
            // Delivered once: to a live listener, or kept until the web asks with getSharedFiles.
            if (hasListeners("sharedFiles")) {
                notifyListeners("sharedFiles", new JSObject().put("files", new JSArray(copies)));
                return;
            }
            synchronized (pendingShared) {
                pendingShared.addAll(copies);
            }
        });
    }

    private void capture(PluginCall call, String callback) {
        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date());
        File file = LocalFiles.newOutboxFile(getContext(), "Foto_" + stamp + ".jpg");
        Uri uri = LocalFiles.providerUri(getContext(), file);
        call.getData().put(CAPTURE_PATH, file.getAbsolutePath());
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("", uri));
        launch(call, intent, callback);
    }

    private void finishCapture(PluginCall call, ActivityResult result, boolean asPages) {
        if (call == null) return;
        getBridge().releaseCall(call);
        String path = call.getData().getString(CAPTURE_PATH);
        File file = path == null ? null : new File(path);
        if (file == null || result.getResultCode() != Activity.RESULT_OK || file.length() == 0) {
            if (file != null) LocalFiles.deleteOutboxFile(getContext(), LocalFiles.providerUri(getContext(), file));
            call.reject("Captura cancelada", NetErrors.CANCELLED);
            return;
        }
        try {
            JSObject described = LocalFiles.describe(getContext(), LocalFiles.providerUri(getContext(), file));
            described.put("mimeType", "image/jpeg");
            if (asPages) call.resolve(new JSObject().put("pages", new JSArray().put(described)));
            else call.resolve(new JSObject().put("file", described));
        } catch (IOException error) {
            call.reject("No se pudo leer la foto", NetErrors.UNAVAILABLE);
        }
    }

    private void launch(PluginCall call, Intent intent, String callback) {
        try {
            startActivityForResult(call, intent, callback);
        } catch (ActivityNotFoundException error) {
            call.reject("No hay ninguna aplicación disponible", NetErrors.UNAVAILABLE);
        }
    }

    private void startExternal(PluginCall call, Intent intent) {
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("No hay ninguna aplicación para abrir este archivo", NetErrors.UNAVAILABLE);
        }
    }

    private static Intent shareIntent(Uri uri, String mimeType) {
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri("", uri));
        return Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    private static Intent openDocument(boolean multiple) {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
    }

    private static boolean photoPickerAvailable() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return true;
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2;
    }

    private static int pickLimit() {
        int limit = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? MediaStore.getPickImagesMaxLimit() : MAX_PICK;
        return Math.max(2, Math.min(limit, MAX_PICK));
    }

    /** Keeps read access across restarts so queued uploads still work later; not every provider allows it. */
    private static void persist(Context context, Uri uri) {
        try {
            context.getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // The grant lasts while the app runs; the transfer reports not_found if it is lost.
        }
    }

    private Uri contentUri(PluginCall call) {
        String value = call.getString("uri");
        if (value == null || !value.startsWith(ContentResolver.SCHEME_CONTENT + "://")) {
            call.reject("Solo se admiten URIs de contenido", NetErrors.INVALID);
            return null;
        }
        return Uri.parse(value);
    }

    @SuppressWarnings("deprecation")
    private static List<Uri> sharedUris(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) for (Uri uri : list) if (uri != null) uris.add(uri);
        } else {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) uris.add(uri);
        }
        if (uris.isEmpty() && intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
        }
        return uris;
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private Uri downloadToMediaStore(Context context, String url, String fileName, String mimeType, boolean authenticated, String requested)
        throws CodedException {
        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Photos");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new CodedException(NetErrors.UNAVAILABLE, "No se pudo crear la descarga");
        boolean done = false;
        try (OutputStream output = resolver.openOutputStream(uri)) {
            if (output == null) throw new CodedException(NetErrors.UNAVAILABLE, "No se pudo crear la descarga");
            Downloader.fetch(context, url, authenticated, output, progress(requested));
            done = true;
        } catch (IOException error) {
            throw new CodedException(NetErrors.classify(error).equals(NetErrors.STORAGE_FULL)
                ? NetErrors.STORAGE_FULL : NetErrors.UNAVAILABLE, "No se pudo guardar la descarga", error);
        } finally {
            if (!done) resolver.delete(uri, null, null);
        }
        ContentValues published = new ContentValues();
        published.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(uri, published, null, null);
        return uri;
    }

    private Uri downloadToAppFolder(Context context, String url, String fileName, boolean authenticated, String requested)
        throws CodedException {
        File folder = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (folder == null) throw new CodedException(NetErrors.UNAVAILABLE, "Almacenamiento no disponible");
        folder.mkdirs();
        File target = uniqueFile(folder, fileName);
        boolean done = false;
        try (OutputStream output = new FileOutputStream(target)) {
            Downloader.fetch(context, url, authenticated, output, progress(requested));
            done = true;
        } catch (IOException error) {
            throw new CodedException(NetErrors.classify(error).equals(NetErrors.STORAGE_FULL)
                ? NetErrors.STORAGE_FULL : NetErrors.UNAVAILABLE, "No se pudo guardar la descarga", error);
        } finally {
            if (!done) target.delete();
        }
        return LocalFiles.providerUri(context, target);
    }

    private Downloader.Progress progress(String url) {
        return (bytes, total) -> notifyListeners(
            "downloadProgress",
            new JSObject().put("url", url).put("bytes", bytes).put("total", total)
        );
    }

    private static File uniqueFile(File folder, String name) {
        File file = new File(folder, name);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String extension = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; file.exists(); i++) file = new File(folder, base + " (" + i + ")" + extension);
        return file;
    }

    /** Removes outbox files that no queued transfer references and are older than a day. */
    private static void cleanOutbox(Context context) {
        Set<String> referenced = TransferQueue.get(context).referencedUris();
        File[] folders = AppDirs.outbox(context).listFiles();
        if (folders == null) return;
        long limit = System.currentTimeMillis() - AppDirs.TEMP_MAX_AGE;
        for (File folder : folders) {
            if (folder.lastModified() >= limit) continue;
            File[] files = folder.isDirectory() ? folder.listFiles() : new File[] { folder };
            boolean used = false;
            if (files != null) {
                for (File file : files) {
                    if (referenced.contains(LocalFiles.providerUri(context, file).toString())) used = true;
                }
            }
            if (!used) AppDirs.delete(folder);
        }
    }
}
