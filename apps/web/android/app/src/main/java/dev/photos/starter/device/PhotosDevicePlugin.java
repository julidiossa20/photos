package dev.photos.starter.device;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.webkit.WebView;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import dev.photos.starter.BuildConfig;
import dev.photos.starter.core.AppDirs;
import dev.photos.starter.core.Background;
import dev.photos.starter.core.Http;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import java.io.File;
import java.io.IOException;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "PhotosDevice")
public class PhotosDevicePlugin extends Plugin {
    private static final int PROBE_TIMEOUT = 8_000;
    private ConnectivityManager.NetworkCallback networkCallback;

    @Override
    public void load() {
        ConnectivityManager connectivity = connectivity();
        if (connectivity == null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                notifyListeners("networkChange", network());
            }

            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                notifyListeners("networkChange", network());
            }

            @Override
            public void onLost(Network network) {
                notifyListeners("networkChange", network());
            }
        };
        try {
            connectivity.registerDefaultNetworkCallback(networkCallback);
        } catch (RuntimeException error) {
            networkCallback = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        ConnectivityManager connectivity = connectivity();
        if (connectivity != null && networkCallback != null) {
            try {
                connectivity.unregisterNetworkCallback(networkCallback);
            } catch (RuntimeException ignored) {
                // Already unregistered.
            }
            networkCallback = null;
        }
    }

    @PluginMethod
    public void getInfo(PluginCall call) {
        try {
            Context context = getContext();
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            JSObject result = new JSObject()
                .put("versionName", info.versionName == null ? "" : info.versionName)
                .put("versionCode", PackageInfoCompat.getLongVersionCode(info))
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("appId", context.getPackageName());
            if (!BuildConfig.GIT_REVISION.isEmpty()) result.put("gitRevision", BuildConfig.GIT_REVISION);
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("No se pudo leer la versión", NetErrors.UNAVAILABLE);
        }
    }

    @PluginMethod
    public void getNetwork(PluginCall call) {
        call.resolve(network());
    }

    @PluginMethod
    public void probeServer(PluginCall call) {
        String url;
        try {
            url = Origins.resolve(null, call.getString("url"));
        } catch (IllegalArgumentException error) {
            call.reject("La dirección debe ser https", NetErrors.INVALID);
            return;
        }
        Background.run(() -> call.resolve(probe(url)));
    }

    @PluginMethod
    public void getStorageUsage(PluginCall call) {
        Background.run(() -> {
            Context context = getContext();
            long temp = AppDirs.sizeOf(AppDirs.share(context)) + AppDirs.sizeOf(AppDirs.update(context)) +
                AppDirs.sizeOf(AppDirs.work(context));
            long cache = Math.max(0, AppDirs.sizeOf(context.getCacheDir()) - temp) + AppDirs.sizeOf(context.getCodeCacheDir());
            call.resolve(
                new JSObject()
                    .put("cacheBytes", cache)
                    .put("tempBytes", temp)
                    .put("pendingBytes", AppDirs.sizeOf(AppDirs.outbox(context)))
            );
        });
    }

    /** Clears WebView and temporary caches; originals, credentials and the upload outbox live elsewhere. */
    @PluginMethod
    public void clearCache(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.clearCache(true);
            Background.run(() -> {
                File[] children = getContext().getCacheDir().listFiles();
                if (children != null) {
                    for (File child : children) {
                        // The WebView owns and already cleared its own cache folders.
                        if (!child.getName().startsWith("WebView")) AppDirs.delete(child);
                    }
                }
                call.resolve();
            });
        });
    }

    private JSObject probe(String url) {
        JSObject result = new JSObject();
        HttpsURLConnection connection = null;
        try {
            connection = Http.open(url, "GET", null);
            connection.setConnectTimeout(PROBE_TIMEOUT);
            connection.setReadTimeout(PROBE_TIMEOUT);
            int status = connection.getResponseCode();
            result.put("ok", status >= 200 && status < 300).put("status", status);
            if (status < 200 || status >= 300) result.put("error", "http");
        } catch (IOException error) {
            String code = NetErrors.classify(error);
            boolean known = NetErrors.DNS.equals(code) || NetErrors.TLS.equals(code) || NetErrors.TIMEOUT.equals(code);
            result.put("ok", false).put("error", known ? code : NetErrors.UNREACHABLE);
        } finally {
            if (connection != null) connection.disconnect();
        }
        return result;
    }

    private JSObject network() {
        ConnectivityManager connectivity = connectivity();
        NetworkCapabilities capabilities = null;
        if (connectivity != null) {
            Network active = connectivity.getActiveNetwork();
            if (active != null) capabilities = connectivity.getNetworkCapabilities(active);
        }
        boolean connected = capabilities != null &&
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        boolean metered = connected && connectivity.isActiveNetworkMetered();
        String type = "none";
        if (connected) {
            if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) type = "wifi";
            else if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) type = "cellular";
            else if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) type = "ethernet";
            else type = metered ? "cellular" : "wifi";
        }
        return new JSObject()
            .put("connected", connected)
            .put("type", type)
            .put("vpn", capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN))
            .put("metered", metered);
    }

    private ConnectivityManager connectivity() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }
}
