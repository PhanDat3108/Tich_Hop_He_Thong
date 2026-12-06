\set ON_ERROR_STOP on
BEGIN;
\i /project-db/002_seed.sql
COMMIT;
