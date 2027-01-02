package dev.photos.starter.transfer;

import android.database.Cursor;

/** One queued upload as stored in the database. */
final class Transfer {
    final String id;
    final String uri;
    final String name;
    final String mime;
    final long size;
    final String target;
    final String source;
    final String status;
    final String error;
    final long bytesSent;
    final String clientId;
    final String sessionId;
    final int attempts;
    final long nextAttemptAt;
    final String mediaId;
    final long lastModified;
    final long updatedAt;
    final String linkKind;
    final String linkId;
    final String linkStatus;

    Transfer(Cursor cursor) {
        id = text(cursor, "id");
        uri = text(cursor, "uri");
        name = text(cursor, "name");
        mime = text(cursor, "mime");
        size = number(cursor, "size");
        target = text(cursor, "target");
        source = text(cursor, "source");
        status = text(cursor, "status");
        error = text(cursor, "error");
        bytesSent = number(cursor, "bytes_sent");
        clientId = text(cursor, "client_id");
        sessionId = text(cursor, "session_id");
        attempts = (int) number(cursor, "attempts");
        nextAttemptAt = number(cursor, "next_attempt_at");
        mediaId = text(cursor, "media_id");
        lastModified = number(cursor, "last_modified");
        updatedAt = number(cursor, "updated_at");
        linkKind = text(cursor, "link_kind");
        linkId = text(cursor, "link_id");
        linkStatus = text(cursor, "link_status");
    }

    boolean isBackup() {
        return "backup".equals(source);
    }

    private static String text(Cursor cursor, String column) {
        int index = cursor.getColumnIndexOrThrow(column);
        return cursor.isNull(index) ? null : cursor.getString(index);
    }

    private static long number(Cursor cursor, String column) {
        int index = cursor.getColumnIndexOrThrow(column);
        return cursor.isNull(index) ? 0 : cursor.getLong(index);
    }
}
