CREATE INDEX "search_history_updated_at_idx" ON "search_history"("updated_at");

CREATE FUNCTION afghan_refresh_institution_search() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM afghan_refresh_work_search(work_id)
  FROM work_institutions WHERE institution_id = NEW.id;
  RETURN NEW;
END
$$;
CREATE TRIGGER refresh_institution_search AFTER UPDATE OF is_public, display_name ON institutions
FOR EACH ROW WHEN (OLD.is_public IS DISTINCT FROM NEW.is_public OR OLD.display_name IS DISTINCT FROM NEW.display_name)
EXECUTE FUNCTION afghan_refresh_institution_search();
