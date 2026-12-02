-- psql variables: app_user, app_password. Run as DB owner/admin after schema.
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=:'app_user') \gexec
REVOKE CONNECT, TEMPORARY ON DATABASE :DBNAME FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE :DBNAME TO :"app_user";
GRANT USAGE ON SCHEMA app TO :"app_user";
GRANT SELECT ON ALL TABLES IN SCHEMA app TO :"app_user";
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO :"app_user";
-- Does not rotate an existing role password or remove existing privileges.
-- Use a new, dedicated app role for this project.
