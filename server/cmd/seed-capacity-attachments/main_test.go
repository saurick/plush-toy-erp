package main

import (
	"context"
	"testing"

	"server/internal/biz"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestCapacityAttachmentDistribution(t *testing.T) {
	ctx := context.Background()
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	const query = "SELECT t.id, t.version, t.owner_role_key, u.id .*SIM-CAP-V1-%.*ORDER BY t.id LIMIT 50"
	columns := []string{"id", "version", "owner_role_key", "actor"}
	mock.ExpectQuery(query).WillReturnRows(sqlmock.NewRows(columns))
	if _, err := capacityTasks(ctx, db); err == nil {
		t.Fatal("expected missing fixture error")
	}
	rows := sqlmock.NewRows(columns)
	for i := range 50 {
		rows.AddRow(i+1, i+2, "pmc", 7)
	}
	mock.ExpectQuery(query).WillReturnRows(rows)
	tasks, err := capacityTasks(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	owners := map[int]int{}
	total := 0
	create := func(_ context.Context, in *biz.BusinessAttachmentCreate) (*biz.BusinessAttachment, error) {
		if in.OwnerID != total%50+1 || in.WorkflowGuard.ExpectedVersion != in.OwnerID+1 ||
			*in.UploadedBy != 7 || in.WorkflowGuard.ActorID != 7 || in.WorkflowGuard.VisibleOwnerRoleKeys[0] != "pmc" {
			t.Fatalf("unexpected attachment owner or guard at %d", total)
		}
		owners[in.OwnerID]++
		total++
		return nil, nil
	}
	for _, n := range []int{17, 983} {
		if err := uploadCapacityAttachments(ctx, tasks, total, n, create); err != nil {
			t.Fatal(err)
		}
	}
	if total != 1000 || len(owners) != 50 {
		t.Fatalf("unexpected distribution %v", owners)
	}
	for id, count := range owners {
		if id <= 0 || count != 20 {
			t.Fatalf("owner %d got %d attachments", id, count)
		}
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
