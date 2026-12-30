package data

import (
	"context"
	"errors"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"server/internal/biz"

	"github.com/DATA-DOG/go-sqlmock"
)

func expectLegacyCoreDemoReferencesAbsent(mock sqlmock.Sqlmock) {
	for _, legacy := range LegacyCoreDemoReferenceSeedDatasets() {
		for _, unit := range legacy.Units {
			mock.ExpectQuery("SELECT id, name, precision, is_active").
				WithArgs(unit.Code).
				WillReturnRows(sqlmock.NewRows([]string{"id", "name", "precision", "is_active"}))
		}
		for _, warehouse := range legacy.Warehouses {
			mock.ExpectQuery("SELECT id, name, type, is_active").
				WithArgs(warehouse.Code).
				WillReturnRows(sqlmock.NewRows([]string{"id", "name", "type", "is_active"}))
		}
	}
}

func TestDefaultCoreDemoReferenceSeedDatasetIsExact(t *testing.T) {
	want := CoreDemoReferenceSeedDataset{
		Prefix: CoreDemoReferenceSeedPrefix,
		Units: []CoreDemoUnitSeed{
			{Code: "EA", Name: "个", Precision: 0},
			{Code: "SET", Name: "套", Precision: 0},
			{Code: "PAIR", Name: "对", Precision: 0},
			{Code: "SHEET", Name: "片", Precision: 0},
			{Code: "STRIP", Name: "条", Precision: 0},
			{Code: "BLOCK", Name: "块", Precision: 0},
			{Code: "YD", Name: "码", Precision: 6},
			{Code: "KG", Name: "千克", Precision: 3},
		},
		Warehouses: []CoreDemoWarehouseSeed{
			{Code: "YS10-CK-01", Name: "原料仓", Type: "MATERIAL"},
			{Code: "YS10-CK-02", Name: "成品仓", Type: "FINISHED_GOODS"},
			{Code: "YS10-CK-03", Name: "待检仓", Type: "MATERIAL"},
			{Code: "YS10-CK-04", Name: "在制仓", Type: "MATERIAL"},
		},
	}
	got := DefaultCoreDemoReferenceSeedDataset()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("unexpected references-only dataset\n got: %#v\nwant: %#v", got, want)
	}
	if err := validateCoreDemoReferenceSeedDataset(got); err != nil {
		t.Fatalf("validateCoreDemoReferenceSeedDataset() error = %v", err)
	}
}

func TestCoreDemoReferenceSeedRejectsAnythingOutsideExactAllowlist(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*CoreDemoReferenceSeedDataset)
	}{
		{
			name: "alternate prefix",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Prefix = "SIM-OTHER"
			},
		},
		{
			name: "extra unit",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Units = append(dataset.Units, CoreDemoUnitSeed{Code: "YS7-DW-12", Name: "箱"})
			},
		},
		{
			name: "changed unit",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Units[0].Name = "只"
			},
		},
		{
			name: "missing warehouse",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Warehouses = dataset.Warehouses[:3]
			},
		},
		{
			name: "extra warehouse",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Warehouses = append(dataset.Warehouses, CoreDemoWarehouseSeed{Code: "YS8-CK-05", Name: "其他仓", Type: "OTHER"})
			},
		},
		{
			name: "changed warehouse",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Warehouses[0].Type = "FINISHED_GOODS"
			},
		},
		{
			name: "duplicate warehouse",
			mutate: func(dataset *CoreDemoReferenceSeedDataset) {
				dataset.Warehouses[1] = dataset.Warehouses[0]
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dataset := DefaultCoreDemoReferenceSeedDataset()
			tt.mutate(&dataset)
			if err := validateCoreDemoReferenceSeedDataset(dataset); !errors.Is(err, ErrCoreDemoSeedInvalidRecord) {
				t.Fatalf("expected ErrCoreDemoSeedInvalidRecord, got %v", err)
			}
		})
	}
}

func TestSeedCoreDemoReferencesUpsertsOnlyExactReferencesIdempotently(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := DefaultCoreDemoReferenceSeedDataset()

	expectRun := func() {
		mock.ExpectBegin()
		for index, unit := range dataset.Units {
			mock.ExpectQuery("INSERT INTO units").
				WithArgs(unit.Code, unit.Name, unit.Precision).
				WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11 + index))
		}
		warehouseIDs := []int{21, 22, 23, 24}
		for index, warehouse := range dataset.Warehouses {
			mock.ExpectQuery("INSERT INTO warehouses").
				WithArgs(warehouse.Code, warehouse.Name, warehouse.Type).
				WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(warehouseIDs[index]))
		}
		expectLegacyCoreDemoReferencesAbsent(mock)
		mock.ExpectCommit()
	}
	expectRun()
	expectRun()
	mock.ExpectClose()

	for run := 0; run < 2; run++ {
		result, err := SeedCoreDemoReferences(context.Background(), db, dataset)
		if err != nil {
			t.Fatalf("SeedCoreDemoReferences() run %d error = %v", run+1, err)
		}
		if result.PrimaryUnitID != 11 || result.PrimaryWarehouseID != 22 {
			t.Fatalf("unexpected primary ids on run %d: %#v", run+1, result)
		}
		if len(result.UnitIDs) != len(dataset.Units) || len(result.WarehouseIDs) != 4 {
			t.Fatalf("unexpected reference counts on run %d: %#v", run+1, result)
		}
		if len(result.MaterialIDs) != 0 || len(result.ProductIDs) != 0 || len(result.ProcessIDs) != 0 || len(result.BOMHeaderIDs) != 0 {
			t.Fatalf("references-only seed wrote an unrelated record kind on run %d: %#v", run+1, result)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestSeedCoreDemoReferencesRetiresExactLegacyReferencesWithoutRewritingHistory(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := DefaultCoreDemoReferenceSeedDataset()
	datasets := LegacyCoreDemoReferenceSeedDatasets()
	if len(datasets) != 5 {
		t.Fatalf("unexpected legacy prefixes: %v", datasets)
	}

	mock.ExpectBegin()
	for index, unit := range dataset.Units {
		mock.ExpectQuery("INSERT INTO units").
			WithArgs(unit.Code, unit.Name, unit.Precision).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11 + index))
	}
	for index, warehouse := range dataset.Warehouses {
		mock.ExpectQuery("INSERT INTO warehouses").
			WithArgs(warehouse.Code, warehouse.Name, warehouse.Type).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(21 + index))
	}
	expectedUnits, expectedWarehouses := map[string]int{}, map[string]int{}
	for i, legacy := range datasets {
		prefix := []string{"YS5", "YS6", "YS7", "YS8", "YS9"}[i]
		if legacy.Prefix != prefix || len(legacy.Units) != []int{1, 11, 11, 11, 0}[i] || len(legacy.Warehouses) != 4 {
			t.Fatalf("unexpected references for %s: %#v", prefix, legacy)
		}
		for _, unit := range legacy.Units {
			if !strings.HasPrefix(unit.Code, prefix+"-DW-") {
				t.Fatalf("unexpected legacy unit %s", unit.Code)
			}
			id := 100 + len(expectedUnits)
			expectedUnits[unit.Code] = id
			mock.ExpectQuery("SELECT id, name, precision, is_active").
				WithArgs(unit.Code).
				WillReturnRows(sqlmock.NewRows([]string{"id", "name", "precision", "is_active"}).AddRow(id, unit.Name, unit.Precision, true))
			mock.ExpectExec("UPDATE units").WithArgs(id).WillReturnResult(sqlmock.NewResult(0, 1))
		}
		for _, warehouse := range legacy.Warehouses {
			if !strings.HasPrefix(warehouse.Code, prefix+"-CK-") {
				t.Fatalf("unexpected legacy warehouse %s", warehouse.Code)
			}
			id := 200 + len(expectedWarehouses)
			expectedWarehouses[warehouse.Code] = id
			mock.ExpectQuery("SELECT id, name, type, is_active").
				WithArgs(warehouse.Code).
				WillReturnRows(sqlmock.NewRows([]string{"id", "name", "type", "is_active"}).AddRow(id, warehouse.Name, warehouse.Type, true))
			mock.ExpectExec("UPDATE warehouses").WithArgs(id).WillReturnResult(sqlmock.NewResult(0, 1))
		}
	}
	mock.ExpectCommit()
	mock.ExpectClose()

	result, err := SeedCoreDemoReferences(context.Background(), db, dataset)
	if err != nil {
		t.Fatalf("SeedCoreDemoReferences() error = %v", err)
	}
	if !reflect.DeepEqual(result.RetiredUnitIDs, expectedUnits) || !reflect.DeepEqual(result.RetiredWarehouseIDs, expectedWarehouses) {
		t.Fatalf("unexpected retired references: %#v", result)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestSeedCoreDemoReferencesRejectsLegacyIdentityDriftAtomically(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := DefaultCoreDemoReferenceSeedDataset()
	legacy := LegacyCoreDemoReferenceSeedDatasets()[0]

	mock.ExpectBegin()
	for index, unit := range dataset.Units {
		mock.ExpectQuery("INSERT INTO units").
			WithArgs(unit.Code, unit.Name, unit.Precision).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11 + index))
	}
	for index, warehouse := range dataset.Warehouses {
		mock.ExpectQuery("INSERT INTO warehouses").
			WithArgs(warehouse.Code, warehouse.Name, warehouse.Type).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(21 + index))
	}
	mock.ExpectQuery("SELECT id, name, precision, is_active").
		WithArgs(legacy.Units[0].Code).
		WillReturnRows(sqlmock.NewRows([]string{"id", "name", "precision", "is_active"}).AddRow(1, "漂移单位", 0, true))
	mock.ExpectRollback()
	mock.ExpectClose()

	_, err = SeedCoreDemoReferences(context.Background(), db, dataset)
	if !errors.Is(err, ErrCoreDemoSeedInvalidRecord) {
		t.Fatalf("expected legacy identity drift rejection, got %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestSeedCoreDemoReferencesRejectsMissingDB(t *testing.T) {
	if _, err := SeedCoreDemoReferences(context.Background(), nil, DefaultCoreDemoReferenceSeedDataset()); !errors.Is(err, ErrCoreDemoSeedMissingDB) {
		t.Fatalf("expected ErrCoreDemoSeedMissingDB, got %v", err)
	}
}

func TestSeedCoreDemoReferencesRollsBackAtomically(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := DefaultCoreDemoReferenceSeedDataset()
	wantErr := errors.New("warehouse write failed")

	mock.ExpectBegin()
	for index, unit := range dataset.Units {
		mock.ExpectQuery("INSERT INTO units").
			WithArgs(unit.Code, unit.Name, unit.Precision).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11 + index))
	}
	mock.ExpectQuery("INSERT INTO warehouses").
		WithArgs(dataset.Warehouses[0].Code, dataset.Warehouses[0].Name, dataset.Warehouses[0].Type).
		WillReturnError(wantErr)
	mock.ExpectRollback()
	mock.ExpectClose()

	if _, err := SeedCoreDemoReferences(context.Background(), db, dataset); !errors.Is(err, wantErr) {
		t.Fatalf("expected warehouse error, got %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestDefaultCoreDemoSeedDatasetIsSimulatedAndComplete(t *testing.T) {
	dataset := DefaultCoreDemoSeedDataset("")
	if dataset.Prefix != CoreDemoSeedPrefix {
		t.Fatalf("unexpected prefix %q", dataset.Prefix)
	}
	if len(dataset.Units) < 4 || len(dataset.Materials) < 7 || len(dataset.Products) < 4 || len(dataset.Warehouses) < 4 || len(dataset.Processes) < 9 || len(dataset.BOMs) < 2 {
		t.Fatalf("default core demo dataset is too small: %#v", dataset)
	}
	if err := validateCoreDemoSeedDataset(dataset); err != nil {
		t.Fatalf("validateCoreDemoSeedDataset() error = %v", err)
	}
	requiredProcesses := map[string]struct {
		outsourcing bool
		inhouse     bool
		operation   string
	}{
		"查货": {outsourcing: true, inhouse: true},
		"手工": {outsourcing: true, inhouse: true, operation: biz.ProductionWIPOperationHandwork},
		"车缝": {outsourcing: true, inhouse: true, operation: biz.ProductionWIPOperationSewing},
		"包装": {outsourcing: true, inhouse: true, operation: biz.ProductionWIPOperationPackaging},
	}
	defaultProcessSortOrder := map[string]int{}
	routeOperations := map[string]string{}
	for _, process := range dataset.Processes {
		if process.ProductionRouteOperationCode != "" {
			routeOperations[process.ProductionRouteOperationCode] = process.Code
		}
		expected, ok := requiredProcesses[process.Name]
		if !ok {
			continue
		}
		if process.Category != process.Name ||
			process.ProductionRouteOperationCode != expected.operation ||
			process.OutsourcingEnabled != expected.outsourcing ||
			process.InhouseEnabled != expected.inhouse {
			t.Fatalf("unexpected default plush process %q: %#v", process.Name, process)
		}
		if !strings.Contains(process.Note, "内制") || strings.Contains(process.Note, "排序") {
			t.Fatalf("default plush process %q must describe only business-facing reference fields: %#v", process.Name, process)
		}
		defaultProcessSortOrder[process.Name] = process.SortOrder
		delete(requiredProcesses, process.Name)
	}
	if len(requiredProcesses) > 0 {
		t.Fatalf("missing default plush processes: %#v", requiredProcesses)
	}
	if defaultProcessSortOrder["车缝"] >= defaultProcessSortOrder["手工"] {
		t.Fatalf("default process display order must show sewing before handwork: %#v", defaultProcessSortOrder)
	}
	for _, operationCode := range []string{
		biz.ProductionWIPOperationFabricProcessing,
		biz.ProductionWIPOperationSewing,
		biz.ProductionWIPOperationHandwork,
		biz.ProductionWIPOperationPackaging,
	} {
		if routeOperations[operationCode] == "" {
			t.Fatalf("missing explicit production route operation binding %q: %#v", operationCode, routeOperations)
		}
	}
	requiredMaterialCategories := map[string]bool{
		"fabric":    false,
		"filling":   false,
		"accessory": false,
		"packing":   false,
		"label":     false,
	}
	for _, material := range dataset.Materials {
		if _, ok := requiredMaterialCategories[material.Category]; ok {
			requiredMaterialCategories[material.Category] = true
		}
	}
	for category, found := range requiredMaterialCategories {
		if !found {
			t.Fatalf("missing material category %q in default core demo dataset", category)
		}
	}
	for _, bom := range dataset.BOMs {
		if len(bom.Items) < 3 {
			t.Fatalf("BOM %q should cover multiple materials, got %#v", bom.Version, bom.Items)
		}
	}
	for _, product := range dataset.Products {
		if !regexp.MustCompile(`^SIM-`).MatchString(product.Code) {
			t.Fatalf("product code must stay simulated, got %q", product.Code)
		}
	}
}

func TestSeedCoreDemoDataRejectsUnsafePrefixAndMissingDB(t *testing.T) {
	if _, err := SeedCoreDemoData(context.Background(), nil, DefaultCoreDemoSeedDataset("")); !errors.Is(err, ErrCoreDemoSeedMissingDB) {
		t.Fatalf("expected ErrCoreDemoSeedMissingDB, got %v", err)
	}
	dataset := DefaultCoreDemoSeedDataset("REAL")
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	mock.ExpectClose()
	if _, err := SeedCoreDemoData(context.Background(), db, dataset); !errors.Is(err, ErrCoreDemoSeedUnsafePrefix) {
		t.Fatalf("expected ErrCoreDemoSeedUnsafePrefix, got %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestSeedCoreDemoDataRejectsForeignRouteOwnerBeforeWrites(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := CoreDemoSeedDataset{
		Prefix: "SIM-TEST",
		Units: []CoreDemoUnitSeed{
			{Code: "EA", Name: "个", Precision: 0},
		},
		Products: []CoreDemoProductSeed{
			{Code: "SIM-TEST-PROD", Name: "毛绒小熊", DefaultUnitCode: "EA"},
		},
		Warehouses: []CoreDemoWarehouseSeed{
			{Code: "SIM-TEST-FG", Name: "成品仓", Type: "FINISHED_GOODS"},
		},
		Processes: []CoreDemoProcessSeed{
			{
				Code:                         "SIM-TEST-PROC-SEWING",
				Name:                         "车缝",
				ProductionRouteOperationCode: biz.ProductionWIPOperationSewing,
			},
		},
	}

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT code\\s+FROM processes\\s+WHERE production_route_operation_code = \\$1\\s+FOR UPDATE").
		WithArgs(biz.ProductionWIPOperationSewing).
		WillReturnRows(sqlmock.NewRows([]string{"code"}).AddRow("YS7-GX-005"))
	mock.ExpectRollback()
	mock.ExpectClose()

	_, err = SeedCoreDemoData(context.Background(), db, dataset)
	if !errors.Is(err, ErrCoreDemoSeedInvalidRecord) || !strings.Contains(err.Error(), "--scenario-references") {
		t.Fatalf("expected guarded Scenario ownership error, got %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestCoreDemoSeedRejectsNumberedImplementationStageLabels(t *testing.T) {
	dataset := DefaultCoreDemoSeedDataset("")
	dataset.Units[0].Name = "Phase" + " 8 模拟单位"
	if err := validateCoreDemoSeedDataset(dataset); !errors.Is(err, ErrCoreDemoSeedInvalidRecord) {
		t.Fatalf("expected numbered implementation stage label rejected, got %v", err)
	}
}

func TestSeedCoreDemoDataUpsertsMinimalDataset(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock.New() error = %v", err)
	}
	dataset := CoreDemoSeedDataset{
		Prefix: "SIM-TEST",
		Units: []CoreDemoUnitSeed{
			{Code: "EA", Name: "个", Precision: 0},
		},
		Materials: []CoreDemoMaterialSeed{
			{Code: "SIM-TEST-MAT", Name: "短毛绒", Category: "fabric", StockCategory: "MAIN", DefaultUnitCode: "EA"},
		},
		Products: []CoreDemoProductSeed{
			{Code: "SIM-TEST-PROD", Name: "毛绒小熊", StyleNo: "SIM-TEST-STYLE", DefaultUnitCode: "EA"},
		},
		Warehouses: []CoreDemoWarehouseSeed{
			{Code: "SIM-TEST-FG", Name: "成品仓", Type: "FINISHED_GOODS"},
		},
		Processes: []CoreDemoProcessSeed{
			{Code: "SIM-TEST-PROC-SEWING", Name: "车缝", Category: "车缝", OutsourcingEnabled: true, SortOrder: 10},
		},
		BOMs: []CoreDemoBOMSeed{
			{
				ProductCode: "SIM-TEST-PROD",
				Version:     "SIM-TEST-BOM-V1",
				Status:      "ACTIVE",
				Items: []CoreDemoBOMItemSeed{
					{MaterialCode: "SIM-TEST-MAT", Quantity: "1.000000", UnitCode: "EA", LossRate: "0.000000"},
				},
			},
		},
	}

	mock.ExpectBegin()
	mock.ExpectQuery("INSERT INTO units").
		WithArgs("EA", "个", 0).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11))
	mock.ExpectQuery("INSERT INTO materials").
		WithArgs("SIM-TEST-MAT", "短毛绒", sqlmock.AnyArg(), sqlmock.AnyArg(), sqlmock.AnyArg(), 11, "MAIN").
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(21))
	mock.ExpectQuery("INSERT INTO products").
		WithArgs("SIM-TEST-PROD", "毛绒小熊", sqlmock.AnyArg(), sqlmock.AnyArg(), 11).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(31))
	mock.ExpectQuery("INSERT INTO product_skus").
		WithArgs(31, "SIM-TEST-PROD", "毛绒小熊", 11).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(32))
	mock.ExpectQuery("INSERT INTO warehouses").
		WithArgs("SIM-TEST-FG", "成品仓", "FINISHED_GOODS").
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(41))
	mock.ExpectQuery("INSERT INTO processes").
		WithArgs("SIM-TEST-PROC-SEWING", "车缝", "车缝", nil, true, false, 10, nil).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(45))
	mock.ExpectQuery("INSERT INTO bom_headers").
		WithArgs(31, "SIM-TEST-BOM-V1", "ACTIVE", sqlmock.AnyArg()).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(51))
	mock.ExpectExec(regexp.QuoteMeta("DELETE FROM bom_items WHERE bom_header_id = $1 AND material_id NOT IN ($2)")).WithArgs(51, 21).WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT id\nFROM bom_items").
		WithArgs(51, 21).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectExec("INSERT INTO bom_items").
		WithArgs(51, 21, "1.000000", 11, "0.000000", sqlmock.AnyArg(), sqlmock.AnyArg()).
		WillReturnResult(sqlmock.NewResult(61, 1))
	mock.ExpectCommit()
	mock.ExpectClose()

	result, err := SeedCoreDemoData(context.Background(), db, dataset)
	if err != nil {
		t.Fatalf("SeedCoreDemoData() error = %v", err)
	}
	if result.PrimaryProductID != 31 || result.PrimaryUnitID != 11 || result.PrimaryWarehouseID != 41 {
		t.Fatalf("unexpected primary ids %#v", result)
	}
	if result.MaterialIDs["SIM-TEST-MAT"] != 21 || result.BOMHeaderIDs["SIM-TEST-PROD"] != 51 {
		t.Fatalf("unexpected seeded ids %#v", result)
	}
	if result.ProcessIDs["SIM-TEST-PROC-SEWING"] != 45 {
		t.Fatalf("unexpected process ids %#v", result.ProcessIDs)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("db.Close() error = %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("ExpectationsWereMet() error = %v", err)
	}
}

func TestSeedScenarioDemoReferencesPreservesEveryEarlierReference(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		mock.ExpectClose()
		if err := db.Close(); err != nil {
			t.Errorf("close seed test database: %v", err)
		}
	})
	dataset := DefaultCoreDemoReferenceSeedDataset()
	mock.ExpectBegin()
	for i, unit := range dataset.Units {
		insert := mock.ExpectQuery(`(?s)INSERT INTO units .*ON CONFLICT \(code\) DO NOTHING`).
			WithArgs(unit.Code, unit.Name, unit.Precision)
		rows := sqlmock.NewRows([]string{"id"})
		if i == 0 {
			insert.WillReturnRows(rows)
			mock.ExpectQuery("SELECT id FROM units WHERE").
				WithArgs(unit.Code, unit.Name, unit.Precision).
				WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(11))
		} else {
			insert.WillReturnRows(rows.AddRow(11 + i))
		}
	}
	for i, warehouse := range dataset.Warehouses {
		mock.ExpectQuery(`(?s)INSERT INTO warehouses .*ON CONFLICT \(code\) DO NOTHING`).WithArgs(warehouse.Code, warehouse.Name, warehouse.Type).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(31 + i))
	}
	// No query, update, or identity assumption is allowed for a previous batch.
	mock.ExpectCommit()
	result, err := SeedScenarioDemoReferences(context.Background(), db, dataset)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.RetiredUnitIDs) != 0 || len(result.RetiredWarehouseIDs) != 0 {
		t.Fatal("shared development references were retired")
	}
	if result.UnitIDs[dataset.Units[0].Code] != 11 || len(result.WarehouseIDs) != len(dataset.Warehouses) {
		t.Fatalf("existing or missing references were not resolved: %+v", result)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestSeedScenarioDemoReferencesRejectsExistingIdentityDrift(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		mock.ExpectClose()
		if err := db.Close(); err != nil {
			t.Errorf("close seed test database: %v", err)
		}
	})
	dataset := DefaultCoreDemoReferenceSeedDataset()
	unit := dataset.Units[0]
	mock.ExpectBegin()
	mock.ExpectQuery(`(?s)INSERT INTO units .*ON CONFLICT \(code\) DO NOTHING`).
		WithArgs(unit.Code, unit.Name, unit.Precision).WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery(`SELECT id FROM units .*precision = \$3 AND is_active IS TRUE`).
		WithArgs(unit.Code, unit.Name, unit.Precision).WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectRollback()
	if _, err := SeedScenarioDemoReferences(context.Background(), db, dataset); !errors.Is(err, ErrCoreDemoSeedInvalidRecord) {
		t.Fatalf("expected drift to stop preparation, got %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestSimulatedProductRepairsDefaultSKUWithoutReassigningIt(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "simulated_product_sku")
	unit := createTestUnit(t, ctx, client, "EA")
	product := CoreDemoProductSeed{Code: "SIM-PROD", Name: "毛绒小熊"}
	seed := func() (int, error) {
		tx, err := data.sqldb.BeginTx(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback() }()
		id, err := UpsertSimulatedProductInTx(ctx, tx, product, unit.ID)
		if err != nil {
			return 0, err
		}
		return id, tx.Commit()
	}
	id, err := seed()
	if err != nil {
		t.Fatal(err)
	}
	sku := client.ProductSKU.Query().OnlyX(ctx)
	client.ProductSKU.UpdateOne(sku).SetIsActive(false).ClearDefaultUnitID().SaveX(ctx)
	product.Name = "毛绒小兔"
	if again, err := seed(); err != nil || again != id {
		t.Fatalf("reseed: %d, %v", again, err)
	}
	got := client.ProductSKU.Query().OnlyX(ctx)
	if got.ID != sku.ID || got.ProductID != id || got.SkuCode != product.Code || !got.IsActive ||
		got.DefaultUnitID == nil || *got.DefaultUnitID != unit.ID || got.SkuName == nil || *got.SkuName != product.Name {
		t.Fatalf("unexpected default SKU %#v", got)
	}
	product.Code = "SIM-OTHER"
	client.ProductSKU.UpdateOne(got).SetSkuCode(product.Code).SaveX(ctx)
	if _, err := seed(); !errors.Is(err, ErrCoreDemoSeedInvalidRecord) {
		t.Fatalf("expected SKU ownership conflict, got %v", err)
	}
	if client.Product.Query().OnlyX(ctx).ID != id || client.ProductSKU.Query().OnlyX(ctx).ProductID != id {
		t.Fatal("SKU conflict must roll back the product")
	}
}
