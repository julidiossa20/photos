package dev.photos.starter.files;

import android.content.Context;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Http;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import dev.photos.starter.session.SessionStore;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import javax.net.ssl.HttpsURLConnection;

/** Streams an HTTPS resource into a sink; the access token is only ever sent to the configured server. */
public final class Downloader {
    public interface Progress {
        void onProgress(long bytes, long total);
    }

    private static final long PROGRESS_INTERVAL = 250;

    private Downloader() {}

    /** Resolves a URL or server-relative path and rejects anything that is not HTTPS. */
    public static String resolve(Context context, String urlOrPath) throws CodedException {
        try {
            return Origins.resolve(SessionStore.get(context).getServer(), urlOrPath);
        } catch (IllegalArgumentException error) {
            throw new CodedException(NetErrors.INVALID, "Dirección no válida");
        }
    }

    /** Downloads into the sink and returns the number of bytes written. */
    public static long fetch(Context context, String url, boolean authenticated, OutputStream sink, Progress progress)
        throws CodedException {
        SessionStore session = SessionStore.get(context);
        boolean withToken = authenticated && Origins.sameOrigin(url, session.getServer());
        if (authenticated && !withToken) throw new CodedException(NetErrors.INVALID, "La descarga no pertenece al servidor");
        String token = withToken ? session.getValidAccessToken() : null;
        HttpsURLConnection connection = null;
        try {
            connection = Http.open(url, "GET", token);
            connection.setRequestProperty("Accept", "*/*");
            int status = connection.getResponseCode();
            if (status == 401 && withToken) {
                connection.disconnect();
                session.invalidateAccess(token);
                token = session.refresh().token;
                connection = Http.open(url, "GET", token);
                connection.setRequestProperty("Accept", "*/*");
                status = connection.getResponseCode();
            }
            if (status != 200) throw new CodedException(NetErrors.forStatus(status), "Descarga rechazada (" + status + ")");
            long total = connection.getContentLengthLong();
            long bytes = 0;
            long lastReport = 0;
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[64 * 1024];
                for (int read; (read = input.read(buffer)) != -1; ) {
                    sink.write(buffer, 0, read);
                    bytes += read;
                    long now = System.currentTimeMillis();
                    if (progress != null && now - lastReport >= PROGRESS_INTERVAL) {
                        lastReport = now;
                        progress.onProgress(bytes, total);
                    }
                }
            }
            if (total >= 0 && bytes != total) throw new CodedException(NetErrors.NETWORK, "Descarga incompleta");
            if (progress != null) progress.onProgress(bytes, total < 0 ? bytes : total);
            return bytes;
        } catch (IOException error) {
            throw new CodedException(NetErrors.pluginCode(error), "No se pudo descargar el archivo", error);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
