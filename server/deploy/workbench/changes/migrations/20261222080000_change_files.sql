-- 正文与历史只保留附件元数据。文件随同一事务写入，旧版本引用不能被覆盖或删除。
CREATE TABLE workbench_changes.files (
  id uuid PRIMARY KEY,
  record_id integer NOT NULL REFERENCES workbench_changes.records (id),
  name text NOT NULL,
  media_type text NOT NULL,
  body bytea NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 5242880)
);
GRANT SELECT, INSERT ON workbench_changes.files TO plush_changes_app;
