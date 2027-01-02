package dev.photos.starter.core;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** ISO-8601 conversions without java.time, which needs API 26. */
public final class Instants {
    private static final String[] PATTERNS = {
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
        "yyyy-MM-dd'T'HH:mm:ssXXX",
        "yyyy-MM-dd'T'HH:mmXXX",
    };

    private Instants() {}

    public static String toIso(long millis) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(millis));
    }

    /** Accepts epoch milliseconds (number or digits) or an ISO date-time with offset; -1 when invalid. */
    public static long parse(Object value) {
        if (value instanceof Number) return ((Number) value).longValue();
        if (!(value instanceof String)) return -1;
        String text = ((String) value).trim();
        if (text.matches("\\d{1,15}")) return Long.parseLong(text);
        for (String pattern : PATTERNS) {
            SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.ROOT);
            format.setLenient(false);
            try {
                return format.parse(text).getTime();
            } catch (ParseException ignored) {
                // Try the next accepted shape.
            }
        }
        return -1;
    }
}
