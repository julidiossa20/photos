package dev.photos.starter.transfer;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

/** Persistent transfer queue and backup bookkeeping in no-backup storage (Room is not used). */
final class TransferDb extends SQLiteOpenHelper {
    static final String TRANSFERS = "transfers";
    static final String BACKUP_MEDIA = "backup_media";
    private static final int VERSION = 2;

    TransferDb(Context context) {
        super(context, context.getNoBackupFilesDir().getPath() + "/photos_transfers.db", null, VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE " + TRANSFERS + " (" +
            "id TEXT PRIMARY KEY, uri TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, " +
            "target TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, error TEXT, " +
            "bytes_sent INTEGER NOT NULL DEFAULT 0, client_id TEXT NOT NULL, session_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, " +
            "next_attempt_at INTEGER NOT NULL DEFAULT 0, media_id TEXT, last_modified INTEGER, " +
            "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, " +
            "link_kind TEXT, link_id TEXT, link_status TEXT)"
        );
        db.execSQL("CREATE INDEX transfers_status ON " + TRANSFERS + " (status, source, created_at)");
        db.execSQL(
            "CREATE TABLE " + BACKUP_MEDIA + " (origin TEXT NOT NULL, media_id TEXT NOT NULL, state TEXT NOT NULL, " +
            "PRIMARY KEY (origin, media_id))"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) {
            // Bill or movement a receipt belongs to, and whether Home linked it.
            db.execSQL("ALTER TABLE " + TRANSFERS + " ADD COLUMN link_kind TEXT");
            db.execSQL("ALTER TABLE " + TRANSFERS + " ADD COLUMN link_id TEXT");
            db.execSQL("ALTER TABLE " + TRANSFERS + " ADD COLUMN link_status TEXT");
        }
    }
}
