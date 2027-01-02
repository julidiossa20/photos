package dev.photos.starter.core;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Validation of the configured server origin and of URLs derived from it. */
public final class Origins {
    private Origins() {}

    /** Returns https://host[:port] or throws when the input is not a bare HTTPS origin. */
    public static String normalize(String input) {
        if (input == null) throw new IllegalArgumentException("Missing origin");
        URI uri = parse(input.trim());
        String path = uri.getRawPath();
        if (
            !"https".equalsIgnoreCase(uri.getScheme()) ||
            uri.getHost() == null ||
            uri.getRawUserInfo() != null ||
            uri.getRawQuery() != null ||
            uri.getRawFragment() != null ||
            (path != null && !path.isEmpty() && !path.equals("/"))
        ) throw new IllegalArgumentException("Origin must be https without path");
        return origin(uri);
    }

    /** Resolves a relative path against the origin; absolute URLs must be HTTPS. */
    public static String resolve(String origin, String urlOrPath) {
        if (urlOrPath == null || urlOrPath.isEmpty()) throw new IllegalArgumentException("Missing URL");
        if (urlOrPath.startsWith("/") && !urlOrPath.startsWith("//")) {
            if (origin == null) throw new IllegalArgumentException("Server not configured");
            return origin + urlOrPath;
        }
        URI uri = parse(urlOrPath);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null) {
            throw new IllegalArgumentException("URL must be https");
        }
        return urlOrPath;
    }

    public static boolean sameOrigin(String url, String origin) {
        if (url == null || origin == null) return false;
        try {
            URI uri = parse(url);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && origin(uri).equals(origin);
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    /** Stable file-name-safe key for data scoped to one server. */
    public static String storageKey(String origin) {
        return Hex.sha256(origin).substring(0, 32);
    }

    private static String origin(URI uri) {
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        return "https://" + host + (port == -1 || port == 443 ? "" : ":" + port);
    }

    private static URI parse(String value) {
        try {
            return new URI(value);
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("Invalid URL", error);
        }
    }
}
