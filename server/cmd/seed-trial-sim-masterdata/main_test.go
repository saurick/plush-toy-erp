package main

import (
	"context"
	"errors"
	"testing"

	"server/internal/data"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestSeedMasterdataCommitsOnlyWithOwnedSKU(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	for _, conflict := range []bool{false, true} {
		mock.ExpectBegin()
		mock.ExpectQuery("INSERT INTO units").WithArgs(defaultUnitCode, "只").
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(1))
		style := defaultProduct + "-STYLE"
		mock.ExpectQuery("INSERT INTO products").WithArgs(defaultProduct, "毛绒小熊", style, style, 1).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(2))
		rows := sqlmock.NewRows([]string{"id"})
		mock.ExpectQuery("INSERT INTO product_skus").WithArgs(2, defaultProduct, "毛绒小熊", 1).WillReturnRows(rows)
		if conflict {
			mock.ExpectRollback()
		} else {
			rows.AddRow(3)
			mock.ExpectCommit()
		}
		unitID, productID, err := seedMasterdata(context.Background(), db, defaultUnitCode, "只", defaultProduct, "毛绒小熊")
		if conflict {
			if !errors.Is(err, data.ErrCoreDemoSeedInvalidRecord) {
				t.Fatalf("expected SKU ownership conflict, got %v", err)
			}
		} else if err != nil || unitID != 1 || productID != 2 {
			t.Fatalf("unexpected result: %d %d %v", unitID, productID, err)
		}
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
