INSERT INTO permissions (permission_key, name, description, module, action, resource, builtin, created_at, updated_at)
VALUES ('production.replan.submit', '提交在制变更', '', 'production', 'submit', 'replan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('production.replan.approve', '审批在制变更', '', 'production', 'approve', 'replan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('production.rework.handover', '核对返工退库实物', '', 'production', 'handover', 'rework', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT (permission_key) DO NOTHING;

WITH assignment(role_key, permission_key) AS (
  VALUES ('pmc', 'production.replan.submit'),
('production', 'production.replan.approve'),
('warehouse', 'production.rework.handover')
), granted AS (
  INSERT INTO role_permissions (role_id, permission_id, created_at)
  SELECT r.id, p.id, CURRENT_TIMESTAMP
  FROM assignment a
  JOIN roles r ON r.role_key = a.role_key AND r.role_type = 'business_default'
  JOIN permissions p ON p.permission_key = a.permission_key
  ON CONFLICT (role_id, permission_id) DO NOTHING
  RETURNING role_id
)
UPDATE roles SET version = version + 1, updated_at = CURRENT_TIMESTAMP
WHERE id IN (SELECT role_id FROM granted);
