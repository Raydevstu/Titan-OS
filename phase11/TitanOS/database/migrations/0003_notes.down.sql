-- 0003_notes (rollback)

DROP TRIGGER IF EXISTS notes_fts_au;
DROP TRIGGER IF EXISTS notes_fts_ad;
DROP TRIGGER IF EXISTS notes_fts_ai;
DROP TABLE IF EXISTS notes_fts;
DROP TABLE IF EXISTS note_attachments;
DROP TABLE IF EXISTS note_versions;
DROP TABLE IF EXISTS notes;
