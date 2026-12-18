import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MapSettings1760000028000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE map_preferences (
        singleton boolean PRIMARY KEY CHECK (singleton),
        tiles text NOT NULL CHECK (tiles IN ('local', 'openfreemap')),
        theme text NOT NULL CHECK (theme IN ('system', 'streets', 'light', 'dark')),
        allow_tiles boolean NOT NULL,
        geocoder text NOT NULL CHECK (geocoder IN ('none', 'photon')),
        allow_geocoding boolean NOT NULL,
        automatic boolean NOT NULL,
        backfill boolean NOT NULL DEFAULT false,
        automatic_since timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (NOT automatic OR (allow_geocoding AND geocoder = 'photon'))
      );
      INSERT INTO map_preferences(singleton, tiles, theme, allow_tiles, geocoder, allow_geocoding, automatic)
        VALUES (true, 'local', 'system', false, 'none', false, false);
      CREATE TABLE media_geocodes (
        owner_id uuid NOT NULL,
        media_id uuid NOT NULL,
        point text NOT NULL,
        status text NOT NULL CHECK (status IN ('pending', 'resolved', 'unavailable', 'failed')),
        attempts smallint NOT NULL DEFAULT 0,
        available_at timestamptz NOT NULL DEFAULT now(),
        label jsonb,
        PRIMARY KEY (owner_id, media_id),
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE TABLE geocode_cache (
        provider text NOT NULL,
        point text NOT NULL,
        label jsonb,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (provider, point)
      );
      CREATE INDEX geocode_cache_expiration ON geocode_cache(expires_at);
      CREATE INDEX media_geographic_window ON media(
        owner_id, ((metadata->'location'->>'longitude')::float8),
        ((metadata->'location'->>'latitude')::float8)
      ) WHERE trashed_at IS NULL AND contribution_state = 'published'
        AND (metadata->>'archived') IS DISTINCT FROM 'true'
        AND metadata->'location'->>'longitude' IS NOT NULL;
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, UPDATE ON map_preferences TO photos_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON media_geocodes, geocode_cache TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(
      'DROP INDEX media_geographic_window; DROP TABLE geocode_cache, media_geocodes, map_preferences',
    );
  }
}
