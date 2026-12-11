package data

import (
	"context"
	"database/sql"
	"testing"

	"server/internal/biz"

	_ "github.com/mattn/go-sqlite3"
)

func TestSeedBuiltinRBACPrunesStaleBuiltinPermissions(t *testing.T) {
	ctx := context.Background()
	db := openRBACPermissionTestDB(t, "admin_rbac_permission_prune")
	defer func() {
		if err := db.Close(); err != nil {
			t.Fatalf("close sqlite failed: %v", err)
		}
	}()
	createRBACPermissionTestSchema(t, ctx, db)

	for _, stmt := range []string{
		`INSERT INTO permissions (id, permission_key, name, module, action, resource, builtin) VALUES
			(1, 'stale.feature.delete', '删除失效功能', 'stale', 'delete', 'stale.feature', true),
			(2, 'erp.help_center.read', '查看帮助中心', 'erp', 'read', 'erp.help_center', true),
			(3, 'custom.local.debug', '本地自定义调试', 'custom', 'read', 'custom.local', false),
			(4, 'help.business.edit', '编辑业务手册企业补充', 'help', 'edit', 'business', true)`,
		`INSERT INTO role_permissions (role_id, permission_id) VALUES
			(9001, 1),
			(9001, 2),
			(9001, 3),
			(9001, 4)`,
	} {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("exec stmt failed: %v\n%s", err, stmt)
		}
	}

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("SeedBuiltinRBACIfNeeded() error = %v", err)
	}

	assertPermissionRowCount(t, ctx, db, "stale.feature.delete", 0)
	assertPermissionRowCount(t, ctx, db, "erp.help_center.read", 0)
	assertPermissionRowCount(t, ctx, db, "help.business.edit", 0)
	assertPermissionRowCount(t, ctx, db, "custom.local.debug", 1)
	assertPermissionRowCount(t, ctx, db, biz.PermissionERPWorkbenchRead, 1)
	assertPermissionBindingCount(t, ctx, db, 1, 0)
	assertPermissionBindingCount(t, ctx, db, 2, 0)
	assertPermissionBindingCount(t, ctx, db, 3, 1)
	assertPermissionBindingCount(t, ctx, db, 4, 0)
}

func TestListPermissionsHidesRowsOutsideRBACSource(t *testing.T) {
	ctx := context.Background()
	db := openRBACPermissionTestDB(t, "admin_rbac_permission_list")
	defer func() {
		if err := db.Close(); err != nil {
			t.Fatalf("close sqlite failed: %v", err)
		}
	}()
	createRBACPermissionTestSchema(t, ctx, db)

	for _, stmt := range []string{
		`INSERT INTO permissions (id, permission_key, name, module, action, resource, builtin) VALUES
			(1, 'stale.feature.read', '查看失效功能', 'stale', 'read', 'stale.feature', true),
			(2, 'workflow.task.read', '查看协同任务', 'workflow', 'read', 'workflow.task', true)`,
	} {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("exec stmt failed: %v\n%s", err, stmt)
		}
	}

	repo := &adminManageRepo{data: &Data{sqldb: db}}
	permissions, err := repo.ListPermissions(ctx)
	if err != nil {
		t.Fatalf("ListPermissions() error = %v", err)
	}
	keys := make(map[string]struct{}, len(permissions))
	for _, permission := range permissions {
		keys[permission.Key] = struct{}{}
	}
	if _, ok := keys["stale.feature.read"]; ok {
		t.Fatalf("stale permission must not be returned: %#v", permissions)
	}
	if _, ok := keys[biz.PermissionWorkflowTaskRead]; !ok {
		t.Fatalf("current permission %s must be returned: %#v", biz.PermissionWorkflowTaskRead, permissions)
	}
}

func TestSeedBuiltinRBACPreservesExistingRolePermissionSelection(t *testing.T) {
	ctx := context.Background()
	db := openRBACPermissionTestDB(t, "admin_rbac_preserve_role_permissions")
	defer func() {
		if err := db.Close(); err != nil {
			t.Fatalf("close sqlite failed: %v", err)
		}
	}()
	createRBACPermissionTestSchema(t, ctx, db)

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("first SeedBuiltinRBACIfNeeded() error = %v", err)
	}
	if _, err := db.ExecContext(ctx, `
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE role_key = $1)`, biz.SalesRoleKey); err != nil {
		t.Fatalf("clear sales permissions failed: %v", err)
	}
	if _, err := db.ExecContext(ctx, `
INSERT INTO role_permissions (role_id, permission_id, created_at)
SELECT r.id, p.id, CURRENT_TIMESTAMP
FROM roles r, permissions p
WHERE r.role_key = $1 AND p.permission_key = $2`, biz.SalesRoleKey, biz.PermissionERPWorkbenchRead); err != nil {
		t.Fatalf("set selected sales permission failed: %v", err)
	}

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("second SeedBuiltinRBACIfNeeded() error = %v", err)
	}
	rows, err := db.QueryContext(ctx, `
SELECT p.permission_key
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
JOIN permissions p ON p.id = rp.permission_id
WHERE r.role_key = $1`, biz.SalesRoleKey)
	if err != nil {
		t.Fatalf("query selected sales permissions failed: %v", err)
	}
	defer func() { _ = rows.Close() }()
	got := []string{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			t.Fatalf("scan selected sales permission failed: %v", err)
		}
		got = append(got, key)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate selected sales permissions failed: %v", err)
	}
	if len(got) != 1 || got[0] != biz.PermissionERPWorkbenchRead {
		t.Fatalf("startup seed overwrote permission-center selection: %#v", got)
	}
}

func TestSeedBuiltinRBACReconcilesSystemRoleAndBumpsVersionOnlyOnChange(t *testing.T) {
	ctx := context.Background()
	db := openRBACPermissionTestDB(t, "admin_rbac_reconcile_system_role")
	defer func() {
		if err := db.Close(); err != nil {
			t.Fatalf("close sqlite failed: %v", err)
		}
	}()
	createRBACPermissionTestSchema(t, ctx, db)

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("first SeedBuiltinRBACIfNeeded() error = %v", err)
	}
	if _, err := db.ExecContext(ctx, `
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE role_key = $1)
  AND permission_id = (SELECT id FROM permissions WHERE permission_key = $2)`,
		biz.AdminRoleKey,
		biz.PermissionSystemAuditRead,
	); err != nil {
		t.Fatalf("remove system role permission failed: %v", err)
	}
	if _, err := db.ExecContext(ctx, "UPDATE roles SET version = 5 WHERE role_key = $1", biz.AdminRoleKey); err != nil {
		t.Fatalf("set system role version failed: %v", err)
	}

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("second SeedBuiltinRBACIfNeeded() error = %v", err)
	}
	var version int
	if err := db.QueryRowContext(ctx, "SELECT version FROM roles WHERE role_key = $1", biz.AdminRoleKey).Scan(&version); err != nil {
		t.Fatalf("load system role version failed: %v", err)
	}
	if version != 6 {
		t.Fatalf("reconciled system role version = %d, want 6", version)
	}
	var restored int
	if err := db.QueryRowContext(ctx, `
SELECT COUNT(*)
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
JOIN permissions p ON p.id = rp.permission_id
WHERE r.role_key = $1 AND p.permission_key = $2`,
		biz.AdminRoleKey,
		biz.PermissionSystemAuditRead,
	).Scan(&restored); err != nil {
		t.Fatalf("count restored system permission failed: %v", err)
	}
	if restored != 1 {
		t.Fatalf("restored system permission count = %d, want 1", restored)
	}

	if err := SeedBuiltinRBACIfNeeded(ctx, db, nil); err != nil {
		t.Fatalf("third SeedBuiltinRBACIfNeeded() error = %v", err)
	}
	if err := db.QueryRowContext(ctx, "SELECT version FROM roles WHERE role_key = $1", biz.AdminRoleKey).Scan(&version); err != nil {
		t.Fatalf("reload system role version failed: %v", err)
	}
	if version != 6 {
		t.Fatalf("unchanged system role version = %d, want 6", version)
	}
}

func openRBACPermissionTestDB(t *testing.T, name string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite3", "file:"+name+"?mode=memory&cache=shared")
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	return db
}

func createRBACPermissionTestSchema(t *testing.T, ctx context.Context, db *sql.DB) {
	t.Helper()
	for _, stmt := range []string{
		`CREATE TABLE permissions (
			id integer primary key,
			permission_key text not null unique,
			name text not null default '',
			description text not null default '',
			module text not null default '',
			action text not null default '',
			resource text not null default '',
			builtin boolean not null default false,
			created_at timestamp null,
			updated_at timestamp null
		)`,
		`CREATE TABLE roles (
			id integer primary key,
			role_key text not null unique,
			name text not null default '',
			description text not null default '',
			builtin boolean not null default false,
			role_type text not null default 'custom',
			disabled boolean not null default false,
			sort_order integer not null default 0,
			version integer not null default 1,
			created_at timestamp null,
			updated_at timestamp null
		)`,
		`CREATE TABLE role_permissions (
			role_id integer not null,
			permission_id integer not null,
			created_at timestamp null,
			unique(role_id, permission_id)
		)`,
		`CREATE TABLE warehouses (
			id integer primary key,
			code text not null unique,
			name text not null default ''
		)`,
		`CREATE TABLE role_data_scopes (
			id integer primary key,
			role_id integer not null,
			resource_type text not null,
			mode text not null,
			resource_ids text not null default '[]',
			created_at timestamp null,
			updated_at timestamp null,
			unique(role_id, resource_type)
		)`,
	} {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("exec schema failed: %v\n%s", err, stmt)
		}
	}
}

func assertPermissionRowCount(t *testing.T, ctx context.Context, db *sql.DB, permissionKey string, want int) {
	t.Helper()
	var got int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM permissions WHERE permission_key = $1", permissionKey).Scan(&got); err != nil {
		t.Fatalf("count permission %s failed: %v", permissionKey, err)
	}
	if got != want {
		t.Fatalf("permission %s row count = %d, want %d", permissionKey, got, want)
	}
}

func assertPermissionBindingCount(t *testing.T, ctx context.Context, db *sql.DB, permissionID int, want int) {
	t.Helper()
	var got int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM role_permissions WHERE permission_id = $1", permissionID).Scan(&got); err != nil {
		t.Fatalf("count permission binding %d failed: %v", permissionID, err)
	}
	if got != want {
		t.Fatalf("permission binding %d row count = %d, want %d", permissionID, got, want)
	}
}
