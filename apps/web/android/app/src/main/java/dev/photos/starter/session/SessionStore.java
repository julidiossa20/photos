package dev.photos.starter.session;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import dev.photos.starter.core.CodedException;
import dev.photos.starter.core.Http;
import dev.photos.starter.core.JwtClaims;
import dev.photos.starter.core.NetErrors;
import dev.photos.starter.core.Origins;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.concurrent.locks.ReentrantLock;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Server origin, refresh token and cached access token shared by the WebView and background workers.
 * Every renewal goes through {@link #refresh()} under one process-wide lock, so a rotated refresh token is never
 * sent twice concurrently.
 */
public final class SessionStore {
    public static final String PREFS = "photos.session";
    private static final String KEY_ORIGIN = "origin";
    private static final String LEGACY_FILE = "refresh.v1";
    private static final String REFRESH_PATH = "/api/v1/auth/android/refresh";
    private static final String LOGOUT_PATH = "/api/v1/auth/android/logout";
    private static final long MIN_VALIDITY = 60_000L;
    private static final long FALLBACK_TTL = 5 * 60_000L;
    private static final ReentrantLock LOCK = new ReentrantLock();
    private static SessionStore instance;

    public static final class Access {
        public final String token;
        public final long expiresAt;

        Access(String token, long expiresAt) {
            this.token = token;
            this.expiresAt = expiresAt;
        }
    }

    private final SharedPreferences prefs;
    private final TokenVault vault;
    private volatile Access access;
    private volatile long generation;

    private SessionStore(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        vault = new TokenVault(context);
    }

    public static synchronized SessionStore get(Context context) {
        if (instance == null) instance = new SessionStore(context.getApplicationContext());
        return instance;
    }

    public String getServer() {
        return prefs.getString(KEY_ORIGIN, null);
    }

    /** Stores a normalized origin; returns true when it replaced a different one and the old session was dropped. */
    public boolean setServer(String origin) {
        LOCK.lock();
        try {
            String current = getServer();
            if (origin.equals(current)) return false;
            // A token issued by another server (or before servers were scoped) must never reach the new one.
            vault.delete(tokenFile(current));
            vault.delete(LEGACY_FILE);
            access = null;
            generation++;
            prefs.edit().putString(KEY_ORIGIN, origin).commit();
            return true;
        } finally {
            LOCK.unlock();
        }
    }

    public String readToken() throws IOException, GeneralSecurityException {
        LOCK.lock();
        try {
            return vault.read(tokenFile(getServer()));
        } finally {
            LOCK.unlock();
        }
    }

    public void writeToken(String token) throws IOException, GeneralSecurityException {
        LOCK.lock();
        try {
            vault.write(tokenFile(getServer()), token);
            access = null;
            generation++;
        } finally {
            LOCK.unlock();
        }
    }

    public boolean removeToken() {
        LOCK.lock();
        try {
            access = null;
            generation++;
            return vault.delete(tokenFile(getServer()));
        } finally {
            LOCK.unlock();
        }
    }

    /** Returns a cached access token with at least a minute left, renewing it otherwise. */
    public String getValidAccessToken() throws CodedException {
        Access current = access;
        if (current != null && current.expiresAt - System.currentTimeMillis() > MIN_VALIDITY) return current.token;
        return refresh().token;
    }

    /** Drops the cached access token after the server rejected it. */
    public void invalidateAccess(String token) {
        Access current = access;
        if (current != null && current.token.equals(token)) access = null;
    }

    /** Rotates the refresh token; rejects with {@code auth} when the user has to sign in again. */
    public Access refresh() throws CodedException {
        long observed = generation;
        LOCK.lock();
        try {
            Access current = access;
            // Another caller renewed while this one waited: reuse its result instead of rotating again.
            if (generation != observed && current != null &&
                current.expiresAt - System.currentTimeMillis() > MIN_VALIDITY) return current;
            String origin = getServer();
            if (origin == null) throw new CodedException(NetErrors.AUTH, "Servidor no configurado");
            String file = tokenFile(origin);
            String token = readOrNull(file);
            if (token == null) throw new CodedException(NetErrors.AUTH, "Sesión no iniciada");
            // Forget the token before sending it, so a crash mid-request cannot replay a consumed token later.
            vault.delete(file);
            access = null;
            generation++;

            Exchange result = exchange(origin, token);
            // The server accepts a just-rotated Android token for a short grace period, so an unreadable
            // answer is retried once with the same token before giving up.
            if (result.uncertain) {
                result = exchange(origin, token);
                if (result.preSend != null || (result.status != 200 && result.status != 401)) result.uncertain = true;
            }
            if (result.uncertain) {
                logout(origin, token);
                throw new CodedException(NetErrors.AUTH, "No se pudo confirmar la renovación de la sesión");
            }
            if (result.preSend != null) {
                restore(file, token);
                throw new CodedException(NetErrors.pluginCode(result.preSend), "No se pudo contactar con el servidor");
            }
            if (result.status != 200 && result.status != 401) {
                // The request was answered before the token was consumed (rate limit, proxy or server error).
                restore(file, token);
                throw new CodedException(NetErrors.SERVER, "El servidor no pudo renovar la sesión; inténtalo más tarde");
            }
            if (result.accessToken == null) throw new CodedException(NetErrors.AUTH, "La sesión ha caducado");
            try {
                vault.write(file, result.refreshToken);
            } catch (IOException | GeneralSecurityException | IllegalArgumentException error) {
                logout(origin, result.refreshToken);
                throw new CodedException(NetErrors.AUTH, "No se pudo guardar la sesión", error);
            }
            Access renewed = new Access(result.accessToken, expiresAt(result.accessToken));
            access = renewed;
            generation++;
            return renewed;
        } finally {
            LOCK.unlock();
        }
    }

    private static final class Exchange {
        IOException preSend;
        boolean uncertain;
        int status;
        String accessToken;
        String refreshToken;
    }

    private Exchange exchange(String origin, String token) {
        Exchange result = new Exchange();
        byte[] body = jsonToken(token);
        HttpsURLConnection connection = null;
        try {
            connection = Http.open(origin + REFRESH_PATH, "POST", null);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setFixedLengthStreamingMode(body.length);
            connection.connect();
        } catch (IOException error) {
            if (connection != null) connection.disconnect();
            result.preSend = error;
            return result;
        }
        try (OutputStream output = connection.getOutputStream()) {
            output.write(body);
            output.flush();
            result.status = connection.getResponseCode();
            if (result.status == 200) {
                JSONObject json = new JSONObject(Http.readBody(connection));
                String accessToken = json.getString("accessToken");
                String refreshToken = json.getString("refreshToken");
                if (accessToken.isEmpty() || !refreshToken.matches(TokenVault.TOKEN_PATTERN)) {
                    throw new JSONException("Malformed renewal");
                }
                result.accessToken = accessToken;
                result.refreshToken = refreshToken;
            } else if (result.status == 504) {
                result.uncertain = true;
            }
        } catch (IOException | JSONException error) {
            result.uncertain = true;
        } finally {
            connection.disconnect();
        }
        return result;
    }

    private void restore(String file, String token) {
        try {
            vault.write(file, token);
        } catch (IOException | GeneralSecurityException | IllegalArgumentException ignored) {
            // The user signs in again; there is nothing safer to do with an unstorable token.
        }
    }

    private String readOrNull(String file) throws CodedException {
        try {
            return vault.read(file);
        } catch (IOException | GeneralSecurityException error) {
            vault.delete(file);
            throw new CodedException(NetErrors.AUTH, "La sesión guardada no es válida", error);
        }
    }

    private static void logout(String origin, String token) {
        HttpsURLConnection connection = null;
        try {
            connection = Http.open(origin + LOGOUT_PATH, "POST", null);
            connection.setConnectTimeout(5_000);
            connection.setReadTimeout(5_000);
            byte[] body = jsonToken(token);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body);
            }
            connection.getResponseCode();
        } catch (IOException ignored) {
            // Best effort: the server also revokes the family when a consumed token is replayed.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static byte[] jsonToken(String token) {
        try {
            return new JSONObject().put("refreshToken", token).toString().getBytes(StandardCharsets.UTF_8);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private static long expiresAt(String accessToken) {
        long now = System.currentTimeMillis();
        try {
            String[] parts = accessToken.split("\\.");
            if (parts.length == 3) {
                byte[] payload = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
                long exp = JwtClaims.expiresAtMillis(new String(payload, StandardCharsets.UTF_8));
                if (exp > now) return exp;
            }
        } catch (IllegalArgumentException ignored) {
            // Fall back to a conservative lifetime.
        }
        return now + FALLBACK_TTL;
    }

    private static String tokenFile(String origin) {
        return origin == null ? LEGACY_FILE : "refresh." + Origins.storageKey(origin);
    }
}
