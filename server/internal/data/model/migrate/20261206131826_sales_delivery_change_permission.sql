INSERT INTO permissions (permission_key, name, description, module, action, resource, builtin, created_at, updated_at)
VALUES ('sales_order.delivery_change.confirm', '确认销售订单余量改期', '', 'sales_order', 'confirm', 'delivery_change', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT (permission_key) DO NOTHING;

WITH granted AS (
 INSERT INTO role_permissions (role_id, permission_id, created_at)
 SELECT r.id, p.id, CURRENT_TIMESTAMP
 FROM roles r JOIN permissions p ON p.permission_key = 'sales_order.delivery_change.confirm'
 WHERE r.role_key = 'boss' AND r.role_type = 'business_default'
 ON CONFLICT (role_id, permission_id) DO NOTHING
 RETURNING role_id
)
UPDATE roles SET version = version + 1, updated_at = CURRENT_TIMESTAMP
WHERE id IN (SELECT role_id FROM granted);
