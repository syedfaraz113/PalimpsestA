BEGIN;
CREATE TABLE IF NOT EXISTS catalogue(id varchar PRIMARY KEY, revision varchar NOT NULL,content text NOT NULL);
ALTER TABLE decision ADD COLUMN IF NOT EXISTS revision varchar NOT NULL DEFAULT 'legacy', ADD COLUMN IF NOT EXISTS request varchar NOT NULL DEFAULT 'legacy', ADD COLUMN IF NOT EXISTS response text;
CREATE OR REPLACE FUNCTION immutable_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append only'; END $$;
DROP TRIGGER IF EXISTS preserve ON decision;
CREATE TRIGGER preserve BEFORE UPDATE OR DELETE ON decision FOR EACH ROW EXECUTE FUNCTION immutable_event();
DROP TRIGGER IF EXISTS preserve ON catalogue;
CREATE TRIGGER preserve BEFORE UPDATE OR DELETE ON catalogue FOR EACH ROW EXECUTE FUNCTION immutable_event();
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='event_bounds' AND conrelid='decision'::regclass) THEN
ALTER TABLE decision ADD CONSTRAINT event_bounds CHECK(version>0 AND actor IN ('curator','historian','examiner') AND (snapshot::jsonb->>'version')::int=version);
END IF;
END $$;
COMMIT;
