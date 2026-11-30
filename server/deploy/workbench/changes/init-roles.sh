psql --no-psqlrc --quiet --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password WORKBENCH_CHANGES_APP_PASSWORD
CREATE ROLE plush_changes_app LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
REVOKE ALL ON DATABASE plush_workbench_changes FROM PUBLIC;
GRANT CONNECT ON DATABASE plush_workbench_changes TO plush_changes_app;
SQL
