package dev.photos.starter.core;

/** Offset arithmetic for the resumable upload protocol. */
public final class ChunkPlan {
    public static final long MIN_CHUNK = 256L * 1024;
    public static final long MAX_CHUNK = 32L * 1024 * 1024;
    public static final long DEFAULT_CHUNK = 8L * 1024 * 1024;

    private ChunkPlan() {}

    /** Server chunk size clamped to sane bounds; zero or negative means the default. */
    public static long chunkSize(long serverChunk) {
        if (serverChunk <= 0) return DEFAULT_CHUNK;
        return Math.max(MIN_CHUNK, Math.min(MAX_CHUNK, serverChunk));
    }

    public static boolean validOffset(long offset, long size) {
        return offset >= 0 && offset <= size;
    }

    /** Bytes to send in the next PUT starting at offset. */
    public static long nextLength(long offset, long size, long chunk) {
        if (!validOffset(offset, size) || chunk <= 0) throw new IllegalArgumentException("Invalid upload offset");
        return Math.min(chunk, size - offset);
    }
}
