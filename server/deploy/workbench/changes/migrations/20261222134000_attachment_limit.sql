-- 普通附件的单文件上限与 AttachmentPolicy.maxBytes 一致，已有文件无需转换。
ALTER TABLE workbench_changes.files
  DROP CONSTRAINT files_body_check,
  ADD CONSTRAINT files_body_check CHECK (octet_length(body) BETWEEN 1 AND 209715200);
