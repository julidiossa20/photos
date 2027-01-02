package dev.photos.starter.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

/** HTTPS-only helpers for native calls; trust comes from the app network security config. */
public final class Http {
    public static final int CONNECT_TIMEOUT = 15_000;
    public static final int READ_TIMEOUT = 30_000;
    private static final int MAX_BODY = 1024 * 1024;

    private Http() {}

    public static HttpsURLConnection open(String url, String method, String bearer) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        if (!(connection instanceof HttpsURLConnection)) {
            connection.disconnect();
            throw new IOException("Only HTTPS is allowed");
        }
        HttpsURLConnection https = (HttpsURLConnection) connection;
        https.setInstanceFollowRedirects(false);
        https.setUseCaches(false);
        https.setConnectTimeout(CONNECT_TIMEOUT);
        https.setReadTimeout(READ_TIMEOUT);
        https.setRequestMethod(method);
        https.setRequestProperty("Accept", "application/json");
        if (bearer != null) https.setRequestProperty("Authorization", "Bearer " + bearer);
        return https;
    }

    public static void writeJson(HttpURLConnection connection, JSONObject body) throws IOException {
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setFixedLengthStreamingMode(bytes.length);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(bytes);
        }
    }

    /** Reads the response or error body as text, capped at 1 MiB. */
    public static String readBody(HttpURLConnection connection) throws IOException {
        int status = connection.getResponseCode();
        InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        if (input == null) return "";
        try (InputStream body = input) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int read; (read = body.read(buffer)) != -1; ) {
                if (bytes.size() + read > MAX_BODY) throw new IOException("Response too large");
                bytes.write(buffer, 0, read);
            }
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** Parses a JSON object body; an empty or invalid body yields an empty object. */
    public static JSONObject readJson(HttpURLConnection connection) throws IOException {
        String text = readBody(connection);
        if (text.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(text);
        } catch (JSONException error) {
            return new JSONObject();
        }
    }
}
