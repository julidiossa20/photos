import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Analysis1760000049000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`
 CREATE TABLE similarity_queue (media_id uuid PRIMARY KEY REFERENCES processing_jobs(media_id) ON DELETE CASCADE);
 CREATE TABLE similarity_links (
 owner_id uuid NOT NULL, a uuid NOT NULL,b uuid NOT NULL,distance smallint NOT NULL,
 PRIMARY KEY(owner_id,a,b),
 FOREIGN KEY(owner_id,a) REFERENCES media(owner_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,b) REFERENCES media(owner_id,id) ON DELETE CASCADE);
 CREATE INDEX similarity_reverse ON similarity_links(owner_id,b);
 CREATE TABLE library_decisions(owner_id uuid REFERENCES libraries(id) ON DELETE CASCADE,category text NOT NULL,signature text NOT NULL,PRIMARY KEY(owner_id,category,signature));
 CREATE FUNCTION queue_similarity() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.status='ready' AND NEW.photo_hash IS NOT NULL THEN
 INSERT INTO public.similarity_queue VALUES(NEW.media_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER ready_similarity AFTER INSERT OR UPDATE OF photo_hash,status ON processing_jobs FOR EACH ROW EXECUTE FUNCTION queue_similarity();
 CREATE INDEX similarity_left ON similarity_links(a);CREATE INDEX similarity_right ON similarity_links(b);
 INSERT INTO similarity_queue SELECT media_id FROM processing_jobs WHERE status='ready' AND photo_hash IS NOT NULL;
 DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='photos_app') THEN
 GRANT SELECT,INSERT,DELETE ON similarity_queue,similarity_links TO photos_app;
 GRANT UPDATE (media_id) ON similarity_queue TO photos_app;
 GRANT SELECT,INSERT ON library_decisions TO photos_app;
 END IF;END $$;`);
    for (let i = 0; i < 7; i++)
      await db.query(
        `CREATE INDEX photo_band_${i} ON processing_jobs(owner_id,substr(photo_hash::text,${1 + i * 9},9)) WHERE photo_hash IS NOT NULL`,
      );
  }
  async down(db: QueryRunner) {
    for (let i = 0; i < 7; i++) await db.query(`DROP INDEX photo_band_${i}`);
    await db.query(
      'DROP TRIGGER ready_similarity ON processing_jobs;DROP FUNCTION queue_similarity();DROP TABLE library_decisions,similarity_links,similarity_queue',
    );
  }
}
