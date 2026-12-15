-- Teapot migration (was 0080 on live until the v9.15 upgrade); idempotent for
-- the same reason as 0900.
-- Remembers which clients a person last worked with, so the posts list and the
-- calendar open on them after the next sign-in, on any device. Kept on the user
-- row as a small JSON document: additive, nullable by default and removed with
-- the account.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS ui_preferences_json text NOT NULL DEFAULT '{}';
