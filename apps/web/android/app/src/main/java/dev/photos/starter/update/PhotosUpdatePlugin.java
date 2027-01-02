package dev.photos.starter.update;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import dev.photos.starter.core.ApkRules;
import dev.photos.starter.core.AppDirs;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Hex;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import dev.photos.starter.files.Downloader;
import dev.photos.starter.files.LocalFiles;
import dev.photos.starter.session.SessionStore;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;

/**
 * Self-update from the server: download, verify size, SHA-256, package, version and signer, then hand the APK to
 * the system installer. Nothing is installed silently.
 */
@CapacitorPlugin(name = "PhotosUpdate")
public class PhotosUpdatePlugin extends Plugin {
    private static final String APK_MIME = "application/vnd.android.package-archive";
    private static final long MAX_APK_BYTES = 512L * 1024 * 1024;

    @Override
    public void load() {
        final File folder = AppDirs.update(getContext());
        Background.run(() -> AppDirs.deleteChildren(folder));
    }

    @PluginMethod
    public void getInstalled(PluginCall call) {
        try {
            PackageInfo info = installed(getContext());
            call.resolve(
                new JSObject()
                    .put("versionName", info.versionName == null ? "" : info.versionName)
                    .put("versionCode", PackageInfoCompat.getLongVersionCode(info))
                    .put("signerSha256", TextUtils.join(",", signers(info)))
            );
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("No se pudo leer la versión instalada", NetErrors.UNAVAILABLE, error);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256");
        final long size = call.getData().optLong("sizeBytes", 0);
        final long versionCode = call.getData().optLong("versionCode", 0);
        final String applicationId = call.getString("applicationId");
        if (url == null || !Hex.isSha256(sha256) || size <= 0 || size > MAX_APK_BYTES || versionCode <= 0) {
            call.reject("Datos de actualización no válidos", NetErrors.INVALID);
            return;
        }
        Context context = getContext();
        // Each deployment has its own app: never install another instance's APK over this one.
        if (applicationId == null || !applicationId.equals(context.getPackageName())) {
            call.reject("La actualización es de otra aplicación", NetErrors.INVALID);
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                .setData(Uri.parse("package:" + context.getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                context.startActivity(settings);
            } catch (RuntimeException ignored) {
                // Some builds hide this screen; the web app explains how to allow installs manually.
            }
            call.resolve(new JSObject().put("status", "permission_required"));
            return;
        }
        Background.run(() -> {
            try {
                File apk = download(url, sha256.toLowerCase(Locale.ROOT), size);
                verify(apk, versionCode);
                openInstaller(apk);
                call.resolve(new JSObject().put("status", "installer_opened"));
            } catch (CodedException error) {
                call.reject(error.getMessage(), error.getCode(), error);
            }
        });
    }

    private File download(String url, String sha256, long size) throws CodedException {
        Context context = getContext();
        String resolved = Downloader.resolve(context, url);
        boolean authenticated = Origins.sameOrigin(resolved, SessionStore.get(context).getServer());
        File folder = AppDirs.update(context);
        AppDirs.deleteChildren(folder);
        folder.mkdirs();
        File apk = new File(folder, "photos-update.apk");
        MessageDigest digest = Hex.sha256();
        long written;
        try (OutputStream output = new DigestOutputStream(new Limited(new FileOutputStream(apk), size), digest)) {
            written = Downloader.fetch(
                context,
                resolved,
                authenticated,
                output,
                (bytes, total) -> notifyListeners("updateProgress", new JSObject().put("bytes", bytes).put("total", size))
            );
        } catch (IOException error) {
            AppDirs.delete(apk);
            throw new CodedException(NetErrors.pluginCode(error), "No se pudo guardar la actualización", error);
        } catch (CodedException error) {
            AppDirs.delete(apk);
            if (error.getCause() instanceof TooLarge) {
                throw new CodedException(NetErrors.INTEGRITY, "La descarga no coincide con la versión publicada", error);
            }
            throw error;
        }
        if (written != size || !Hex.encode(digest.digest()).equals(sha256)) {
            AppDirs.delete(apk);
            throw new CodedException(NetErrors.INTEGRITY, "La descarga no coincide con la versión publicada");
        }
        return apk;
    }

    private void verify(File apk, long announcedVersionCode) throws CodedException {
        Context context = getContext();
        PackageManager manager = context.getPackageManager();
        PackageInfo candidate = archiveInfo(manager, apk);
        String reason;
        try {
            PackageInfo current = installed(context);
            reason = candidate == null
                ? "package"
                : ApkRules.reject(
                    context.getPackageName(),
                    PackageInfoCompat.getLongVersionCode(current),
                    signers(current),
                    candidate.packageName,
                    PackageInfoCompat.getLongVersionCode(candidate),
                    signers(candidate),
                    announcedVersionCode
                );
        } catch (PackageManager.NameNotFoundException error) {
            reason = "package";
        }
        if (reason == null) return;
        AppDirs.delete(apk);
        String message;
        if ("version".equals(reason)) message = "La actualización no es más reciente que la versión instalada";
        else if ("signer".equals(reason)) message = "La actualización no está firmada por el mismo editor";
        else message = "El archivo no es una actualización de Photos";
        throw new CodedException(NetErrors.INTEGRITY, message);
    }

    private void openInstaller(File apk) throws CodedException {
        Context context = getContext();
        Uri uri = LocalFiles.providerUri(context, apk);
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, APK_MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
        } catch (RuntimeException error) {
            throw new CodedException(NetErrors.UNAVAILABLE, "No se pudo abrir el instalador");
        }
    }

    private static PackageInfo installed(Context context) throws PackageManager.NameNotFoundException {
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : signaturesFlag();
        return context.getPackageManager().getPackageInfo(context.getPackageName(), flags);
    }

    private static PackageInfo archiveInfo(PackageManager manager, File apk) {
        String path = apk.getAbsolutePath();
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo info = manager.getPackageArchiveInfo(path, PackageManager.GET_SIGNING_CERTIFICATES);
            if (info != null && info.signingInfo != null) return info;
        }
        return manager.getPackageArchiveInfo(path, signaturesFlag());
    }

    /** SHA-256 of the current signing certificates, lower-case hex, sorted. */
    private static Set<String> signers(PackageInfo info) {
        Set<String> result = new TreeSet<>();
        Signature[] signatures = null;
        if (Build.VERSION.SDK_INT >= 28 && info.signingInfo != null) {
            signatures = info.signingInfo.getApkContentsSigners();
        }
        if (signatures == null) signatures = legacySignatures(info);
        if (signatures != null) for (Signature signature : signatures) result.add(Hex.sha256(signature.toByteArray()));
        return result;
    }

    @SuppressWarnings("deprecation")
    private static int signaturesFlag() {
        return PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static Signature[] legacySignatures(PackageInfo info) {
        return info.signatures;
    }

    /** Refuses to write more than the announced size, so a wrong URL cannot fill the disk. */
    private static final class Limited extends FilterOutputStream {
        private final long limit;
        private long written;

        Limited(OutputStream output, long limit) {
            super(output);
            this.limit = limit;
        }

        @Override
        public void write(int value) throws IOException {
            check(1);
            out.write(value);
        }

        @Override
        public void write(byte[] buffer, int offset, int length) throws IOException {
            check(length);
            out.write(buffer, offset, length);
        }

        private void check(int length) throws IOException {
            written += length;
            if (written > limit) throw new TooLarge();
        }
    }

    private static final class TooLarge extends IOException {
        TooLarge() {
            super("Update larger than announced");
        }
    }
}
