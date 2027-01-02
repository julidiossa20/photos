package dev.photos.starter.core;

/** Exponential retry schedule for queued transfers. */
public final class Backoff {
    public static final int MAX_ATTEMPTS = 8;
    public static final long BASE_MILLIS = 30_000L;
    public static final long MAX_MILLIS = 60 * 60_000L;

    private Backoff() {}

    /** Delay before the next try after the given number of failed attempts (1-based). */
    public static long delayMillis(int failedAttempts) {
        int shift = Math.max(0, Math.min(failedAttempts - 1, 20));
        return Math.min(MAX_MILLIS, BASE_MILLIS << shift);
    }

    public static boolean exhausted(int failedAttempts) {
        return failedAttempts >= MAX_ATTEMPTS;
    }
}
