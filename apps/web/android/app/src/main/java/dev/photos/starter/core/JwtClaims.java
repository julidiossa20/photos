package dev.photos.starter.core;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reads the expiry of an access token from its already decoded payload. */
public final class JwtClaims {
    private static final Pattern EXP = Pattern.compile("\"exp\"\\s*:\\s*(\\d{1,12})");

    private JwtClaims() {}

    /** Expiry in epoch milliseconds, or -1 when absent. */
    public static long expiresAtMillis(String payloadJson) {
        if (payloadJson == null) return -1;
        Matcher matcher = EXP.matcher(payloadJson);
        return matcher.find() ? Long.parseLong(matcher.group(1)) * 1000L : -1;
    }
}
