CREATE SCHEMA workbench_changes;
REVOKE ALL ON SCHEMA workbench_changes FROM PUBLIC;
GRANT USAGE ON SCHEMA workbench_changes TO plush_changes_app;

CREATE TABLE workbench_changes.store_identity (
  name text PRIMARY KEY CHECK (name = 'plush-workbench-changes')
);
INSERT INTO workbench_changes.store_identity (name) VALUES ('plush-workbench-changes');

CREATE TABLE workbench_changes.records (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  imported_digest text UNIQUE
);

CREATE TABLE workbench_changes.write_receipts (
  request_id uuid PRIMARY KEY,
  digest text NOT NULL,
  record_id integer REFERENCES workbench_changes.records (id)
);

GRANT SELECT ON workbench_changes.store_identity TO plush_changes_app;
GRANT SELECT, INSERT, UPDATE ON workbench_changes.records, workbench_changes.write_receipts TO plush_changes_app;
GRANT USAGE ON SEQUENCE workbench_changes.records_id_seq TO plush_changes_app;
