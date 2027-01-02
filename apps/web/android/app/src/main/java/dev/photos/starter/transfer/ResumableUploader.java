package dev.photos.starter.transfer;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import dev.photos.starter.core.ChunkPlan;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Http;
import dev.photos.starter.core.Instants;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.files.LocalFiles;
import dev.photos.starter.session.SessionStore;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Client for the resumable upload protocol: create or resume a session, stream chunks from the content URI at the
 * server offset, then complete. The client id persists with the queue item so a restart resumes the same session.
 */
final class ResumableUploader {
    interface Control {
        boolean stopped();

        void progress(long bytesSent);
    }

    /** A failed attempt; retryable ones go back to the queue with backoff. */
    static final class Failure extends Exception {
        final String code;
        final boolean retryable;

        Failure(String code, boolean retryable, String message) {
            super(message);
            this.code = code;
            this.retryable = retryable;
        }
    }

    /** The worker was stopped or the item paused or cancelled mid-transfer. */
    static final class Stopped extends Exception {}

    private static final String BASE = "/api/v1/uploads/sessions";
    private static final String SOURCES = "photos_upload_sources";
    private static final int MAX_STALLS = 5;
    private static final int MAX_COMPLETE_WAITS = 60;
    private static final long DEFAULT_RETRY_AFTER = 2_000L;
    private static final long MAX_RETRY_AFTER = 30_000L;

    private static final class Response {
        final int status;
        final JSONObject body;
        final long retryAfterMillis;

        Response(int status, JSONObject body, long retryAfterMillis) {
            this.status = status;
            this.body = body;
            this.retryAfterMillis = retryAfterMillis;
        }
    }

    private static long retryAfter(String header) {
        if (header == null || !header.trim().matches("\\d{1,4}")) return DEFAULT_RETRY_AFTER;
        return Math.max(1_000L, Math.min(MAX_RETRY_AFTER, Long.parseLong(header.trim()) * 1_000L));
    }

    private final Context context;
    private final TransferQueue queue;
    private final SessionStore session;
    private String origin;
    private String token;
    private boolean renewed;

    ResumableUploader(Context context, TransferQueue queue) {
        this.context = context;
        this.queue = queue;
        this.session = SessionStore.get(context);
    }

    /** Uploads one item and returns COMPLETED or DUPLICATE. */
    String upload(Transfer transfer, Control control) throws Failure, Stopped {
        origin = session.getServer();
        token = null;
        renewed = false;
        if (origin == null) throw new Failure(NetErrors.AUTH, false, "Sin servidor configurado");
        if (transfer.size <= 0) throw new Failure(NetErrors.INVALID, false, "Archivo vacío");
        JSONObject state = open(transfer);
        String sessionId = state.optString("id");
        long chunk = ChunkPlan.chunkSize(state.optLong("chunkSize", 0));
        int restarts = 0;
        int stalls = 0;
        int waits = 0;
        InputStream input = null;
        long position = 0;
        try {
            while (true) {
                if (control.stopped()) throw new Stopped();
                String phase = state.optString("status", "open");
                if ("completed".equals(phase)) {
                    forgetSource(sessionId);
                    return finish(transfer, state.optJSONObject("result"), state);
                }
                if ("failed".equals(phase)) throw new Failure(NetErrors.INVALID, false, "El servidor rechazó el archivo");
                boolean ready = "processing".equals(phase);
                if (!ready && !"open".equals(phase)) {
                    // The server closed this session (expired or cancelled elsewhere): start a fresh one once.
                    if (++restarts > 1) throw new Failure(NetErrors.SERVER, true, "La sesión de carga se cerró");
                    queue.resetSession(transfer.id);
                    state = create(reload(transfer));
                    sessionId = state.optString("id");
                    continue;
                }
                if (state.optLong("size", transfer.size) != transfer.size) {
                    throw new Failure(NetErrors.INVALID, false, "El tamaño no coincide con la sesión");
                }
                long offset = ready ? transfer.size : state.optLong("offset", -1);
                if (!ChunkPlan.validOffset(offset, transfer.size)) {
                    throw new Failure(NetErrors.SERVER, true, "Desplazamiento no válido");
                }
                queue.saveProgress(transfer.id, offset);
                control.progress(offset);
                if (offset == transfer.size) {
                    Response done = send("POST", BASE + "/" + sessionId + "/complete", null);
                    boolean processing = done.status == 202 ||
                        (done.status == 200 && "processing".equals(done.body.optString("status")));
                    if (processing || done.status == 429) {
                        // Another request is incorporating the file or the server is busy: ask again later.
                        if (++waits > MAX_COMPLETE_WAITS) {
                            throw new Failure(NetErrors.SERVER, true, "El servidor sigue procesando el archivo");
                        }
                        pause(done.retryAfterMillis);
                        state = fetch(sessionId);
                        continue;
                    }
                    if (done.status == 200) {
                        forgetSource(sessionId);
                        return finish(transfer, done.body.optJSONObject("result"), done.body);
                    }
                    if (done.status == 409 && done.body.has("offset")) {
                        state = fetch(sessionId);
                        continue;
                    }
                    throw statusFailure(done.status);
                }
                if (input == null || position > offset) {
                    close(input);
                    input = null;
                    LocalFiles.Source source = openSource(transfer);
                    Boolean sent = offset > 0 ? sourceKind(sessionId) : null;
                    if (sent != null && sent != source.original) {
                        // The bytes on the server came from the other variant (location access changed):
                        // mixing redacted and original content would corrupt the file, so start over.
                        close(source.input);
                        if (++restarts > 1) throw new Failure(NetErrors.SERVER, true, "El origen del archivo cambió");
                        forgetSource(sessionId);
                        discard(sessionId);
                        queue.resetSession(transfer.id);
                        state = create(reload(transfer));
                        sessionId = state.optString("id");
                        chunk = ChunkPlan.chunkSize(state.optLong("chunkSize", 0));
                        continue;
                    }
                    if (sent == null) rememberSource(sessionId, source.original);
                    input = source.input;
                    position = 0;
                }
                skip(input, offset - position);
                position = offset;
                long length = ChunkPlan.nextLength(offset, transfer.size, chunk);
                int status;
                JSONObject body;
                HttpsURLConnection connection = null;
                try {
                    connection = connect("PUT", BASE + "/" + sessionId);
                    connection.setRequestProperty("Upload-Offset", String.valueOf(offset));
                    connection.setRequestProperty("Content-Type", "application/offset+octet-stream");
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(length);
                    try (OutputStream output = connection.getOutputStream()) {
                        copy(input, output, offset, length, control);
                    }
                    position += length;
                    status = connection.getResponseCode();
                    body = Http.readJson(connection);
                } catch (IOException error) {
                    close(input);
                    input = null;
                    throw new Failure(NetErrors.classify(error), true, "Conexión interrumpida");
                } finally {
                    if (connection != null) connection.disconnect();
                }
                if (status == 200) {
                    stalls = 0;
                    state = withOffset(state, body.optLong("offset", offset + length));
                } else if (status == 409) {
                    long server = body.optLong("offset", -1);
                    if (server == offset && ++stalls > MAX_STALLS) {
                        throw new Failure(NetErrors.SERVER, true, "Otra conexión está enviando este archivo");
                    }
                    if (server == offset) pause(2000);
                    state = fetch(sessionId);
                } else if (status == 401 && !renewed) {
                    renew();
                    close(input);
                    input = null;
                } else if (status == 404) {
                    if (++restarts > 1) throw new Failure(NetErrors.SERVER, true, "La sesión de carga desapareció");
                    queue.saveSession(transfer.id, null);
                    state = open(reload(transfer));
                    sessionId = state.optString("id");
                    chunk = ChunkPlan.chunkSize(state.optLong("chunkSize", 0));
                } else {
                    throw statusFailure(status);
                }
            }
        } finally {
            close(input);
        }
    }

    /** Best-effort release of the server session after a cancellation. */
    void discard(String sessionId) {
        if (sessionId == null) return;
        forgetSource(sessionId);
        origin = session.getServer();
        if (origin == null) return;
        try {
            send("DELETE", BASE + "/" + sessionId, null);
        } catch (Failure ignored) {
            // The server expires abandoned sessions on its own.
        }
    }

    /** The stored row after a session change; a missing row means the item was cancelled meanwhile. */
    private Transfer reload(Transfer transfer) throws Stopped {
        Transfer current = queue.find(transfer.id);
        if (current == null) throw new Stopped();
        return current;
    }

    private JSONObject open(Transfer transfer) throws Failure {
        if (transfer == null) throw new Failure(NetErrors.NOT_FOUND, false, "Transferencia eliminada");
        if (transfer.sessionId != null) {
            Response current = send("GET", BASE + "/" + transfer.sessionId, null);
            if (current.status == 200) return current.body;
            if (current.status != 404) throw statusFailure(current.status);
            queue.saveSession(transfer.id, null);
        }
        return create(transfer);
    }

    private JSONObject create(Transfer transfer) throws Failure {
        if (transfer == null) throw new Failure(NetErrors.NOT_FOUND, false, "Transferencia eliminada");
        JSONObject input = new JSONObject();
        try {
            input.put("target", transfer.target);
            input.put("clientUploadId", transfer.clientId);
            input.put("fileName", LocalFiles.safeName(transfer.name, "archivo"));
            input.put("mimeType", transfer.mime);
            input.put("size", transfer.size);
            if (transfer.lastModified > 0) input.put("lastModified", Instants.toIso(transfer.lastModified));
            if (transfer.linkKind != null) {
                input.put("link", new JSONObject().put("kind", transfer.linkKind).put("id", transfer.linkId));
            }
        } catch (JSONException error) {
            throw new Failure(NetErrors.INVALID, false, "Datos de carga no válidos");
        }
        Response created = send("POST", BASE, input);
        if (created.status == 409) {
            // The client id belongs to another upload; a new id makes the request unambiguous.
            queue.resetSession(transfer.id);
            throw new Failure(NetErrors.SERVER, true, "Identificador de carga en conflicto");
        }
        if (created.status != 200 && created.status != 201) throw statusFailure(created.status);
        String id = created.body.optString("id", "");
        if (id.isEmpty()) throw new Failure(NetErrors.SERVER, true, "Respuesta incompleta");
        queue.saveSession(transfer.id, id);
        return created.body;
    }

    private JSONObject fetch(String sessionId) throws Failure {
        Response current = send("GET", BASE + "/" + sessionId, null);
        if (current.status == 200) return current.body;
        throw statusFailure(current.status);
    }

    /** JSON request with one transparent token renewal on 401. */
    private Response send(String method, String path, JSONObject body) throws Failure {
        while (true) {
            HttpsURLConnection connection = null;
            try {
                connection = connect(method, path);
                if (body != null) Http.writeJson(connection, body);
                int status = connection.getResponseCode();
                if (status == 401 && !renewed) {
                    renew();
                    continue;
                }
                return new Response(
                    status,
                    Http.readJson(connection),
                    retryAfter(connection.getHeaderField("Retry-After"))
                );
            } catch (IOException error) {
                throw new Failure(NetErrors.classify(error), true, "Sin conexión con el servidor");
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
    }

    private HttpsURLConnection connect(String method, String path) throws Failure, IOException {
        if (token == null) {
            try {
                token = session.getValidAccessToken();
            } catch (CodedException error) {
                throw tokenFailure(error);
            }
        }
        return Http.open(origin + path, method, token);
    }

    private void renew() throws Failure {
        renewed = true;
        if (token != null) session.invalidateAccess(token);
        try {
            token = session.refresh().token;
        } catch (CodedException error) {
            throw tokenFailure(error);
        }
    }

    private static Failure tokenFailure(CodedException error) {
        boolean auth = NetErrors.AUTH.equals(error.getCode());
        return new Failure(error.getCode(), !auth, "No se pudo renovar la sesión");
    }

    private static Failure statusFailure(int status) {
        if (status == 401) return new Failure(NetErrors.AUTH, false, "Sesión no válida");
        return new Failure(
            NetErrors.transientStatus(status) ? NetErrors.SERVER : NetErrors.forStatus(status),
            NetErrors.transientStatus(status),
            "El servidor respondió " + status
        );
    }

    /** Keeps the Home link result of a receipt before reporting the outcome. */
    private String finish(Transfer transfer, JSONObject result, JSONObject response) throws Failure {
        JSONObject link = result == null ? null : result.optJSONObject("link");
        if (link != null) queue.saveLinkStatus(transfer.id, link.optString("status", null));
        return outcome(result, response);
    }

    private static String outcome(JSONObject result, JSONObject response) throws Failure {
        boolean rejected = response.optBoolean("rejected") || (result != null && result.optBoolean("rejected"));
        if (rejected) throw new Failure(NetErrors.INVALID, false, "El servidor rechazó el archivo");
        boolean duplicate = response.optBoolean("duplicate") || (result != null && result.optBoolean("duplicate"));
        return duplicate ? TransferQueue.DUPLICATE : TransferQueue.COMPLETED;
    }

    private static JSONObject withOffset(JSONObject state, long offset) throws Failure {
        try {
            return state.put("offset", offset);
        } catch (JSONException error) {
            throw new Failure(NetErrors.SERVER, true, "Respuesta no válida");
        }
    }

    /** Whether the bytes already sent to a session came from the unredacted original; null if unknown. */
    private Boolean sourceKind(String sessionId) {
        SharedPreferences prefs = context.getSharedPreferences(SOURCES, Context.MODE_PRIVATE);
        return prefs.contains(sessionId) ? prefs.getBoolean(sessionId, false) : null;
    }

    private void rememberSource(String sessionId, boolean original) {
        context.getSharedPreferences(SOURCES, Context.MODE_PRIVATE).edit().putBoolean(sessionId, original).apply();
    }

    private void forgetSource(String sessionId) {
        if (sessionId == null || sessionId.isEmpty()) return;
        context.getSharedPreferences(SOURCES, Context.MODE_PRIVATE).edit().remove(sessionId).apply();
    }
    private LocalFiles.Source openSource(Transfer transfer) throws Failure {
        try {
            return LocalFiles.openSource(context, Uri.parse(transfer.uri));
        } catch (FileNotFoundException | SecurityException error) {
            throw new Failure(NetErrors.NOT_FOUND, false, "El archivo original ya no está disponible");
        } catch (IOException error) {
            throw new Failure(NetErrors.NOT_FOUND, false, "No se pudo leer el archivo original");
        }
    }

    private static void skip(InputStream input, long count) throws Failure {
        try {
            byte[] buffer = null;
            long remaining = count;
            while (remaining > 0) {
                long skipped = input.skip(remaining);
                if (skipped <= 0) {
                    if (buffer == null) buffer = new byte[64 * 1024];
                    int read = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (read < 0) throw new Failure(NetErrors.NOT_FOUND, false, "El archivo original cambió");
                    skipped = read;
                }
                remaining -= skipped;
            }
        } catch (IOException | SecurityException error) {
            throw new Failure(NetErrors.NOT_FOUND, false, "No se pudo leer el archivo original");
        }
    }

    /** Copies one chunk; source read errors are permanent, socket write errors surface as IOException. */
    private static void copy(InputStream input, OutputStream output, long offset, long length, Control control)
        throws IOException, Failure, Stopped {
        byte[] buffer = new byte[64 * 1024];
        long sent = 0;
        while (sent < length) {
            if (control.stopped()) throw new Stopped();
            int read;
            try {
                read = input.read(buffer, 0, (int) Math.min(buffer.length, length - sent));
            } catch (IOException | SecurityException error) {
                throw new Failure(NetErrors.NOT_FOUND, false, "No se pudo leer el archivo original");
            }
            if (read < 0) throw new Failure(NetErrors.NOT_FOUND, false, "El archivo original cambió");
            output.write(buffer, 0, read);
            sent += read;
            control.progress(offset + sent);
        }
    }

    private static void pause(long millis) throws Stopped {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new Stopped();
        }
    }

    private static void close(InputStream input) {
        if (input == null) return;
        try {
            input.close();
        } catch (IOException ignored) {
            // Nothing useful to do for a read-only stream.
        }
    }
}
