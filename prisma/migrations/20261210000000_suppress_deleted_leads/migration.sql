ALTER TABLE "Artist" ADD COLUMN "leadSuppressedAt" TIMESTAMP(3);

-- Serialize lead inserts with deletions so an in-flight import cannot recreate a deleted lead.
CREATE FUNCTION reject_suppressed_artist_lead() RETURNS trigger AS $$
DECLARE
  suppression_time TIMESTAMP(3);
BEGIN
  SELECT "leadSuppressedAt" INTO suppression_time
  FROM "Artist" WHERE "id" = NEW."artistId" FOR UPDATE;
  IF suppression_time IS NOT NULL THEN
    RAISE EXCEPTION 'Lead creation is blocked for this artist' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reject_suppressed_artist_lead_trigger
BEFORE INSERT OR UPDATE OF "artistId" ON "Lead"
FOR EACH ROW EXECUTE FUNCTION reject_suppressed_artist_lead();
