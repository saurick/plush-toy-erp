package data

import (
	"context"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/contact"
	"server/internal/data/model/ent/customer"
	"server/internal/data/model/ent/material"
	"server/internal/data/model/ent/process"
	"server/internal/data/model/ent/product"
	"server/internal/data/model/ent/productsku"
	"server/internal/data/model/ent/supplier"
	"server/internal/data/model/ent/unit"
	"server/internal/data/model/ent/warehouse"
	"server/internal/unitpolicy"

	"github.com/go-kratos/kratos/v2/log"
)

type masterDataRepo struct {
	data *Data
	log  *log.Helper
}

func NewMasterDataRepo(d *Data, logger log.Logger) *masterDataRepo {
	return &masterDataRepo{
		data: d,
		log:  log.NewHelper(log.With(logger, "module", "data.masterdata_repo")),
	}
}

var _ biz.MasterDataRepo = (*masterDataRepo)(nil)
var _ biz.WarehouseAccessRepo = (*masterDataRepo)(nil)

func (r *masterDataRepo) CreateCustomer(ctx context.Context, in *biz.CustomerMutation) (*biz.Customer, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	row, err := createCustomerWithClient(ctx, tx.Client(), r.data.sqlDialect, in)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entCustomerToBiz(row), nil
}

func (r *masterDataRepo) UpdateCustomer(ctx context.Context, id int, in *biz.CustomerMutation) (*biz.Customer, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	row, err := updateCustomerWithClient(ctx, tx.Client(), r.data.sqlDialect, id, in)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entCustomerToBiz(row), nil
}

func (r *masterDataRepo) SaveCustomerWithContacts(ctx context.Context, id int, in *biz.CustomerMutation, contacts []*biz.ContactSaveMutation) (*biz.CustomerWithContacts, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()

	var customerRow *ent.Customer
	if id > 0 {
		customerRow, err = updateCustomerWithClient(ctx, tx.Client(), r.data.sqlDialect, id, in)
	} else {
		customerRow, err = createCustomerWithClient(ctx, tx.Client(), r.data.sqlDialect, in)
	}
	if err != nil {
		return nil, err
	}
	savedContacts, err := saveContactsForOwner(ctx, tx.Client(), biz.ContactOwnerCustomer, customerRow.ID, contacts)
	if err != nil {
		return nil, err
	}
	out := &biz.CustomerWithContacts{
		Customer: entCustomerToBiz(customerRow),
		Contacts: savedContacts,
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *masterDataRepo) GetCustomer(ctx context.Context, id int) (*biz.Customer, error) {
	row, err := r.data.postgres.Customer.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrCustomerNotFound
		}
		return nil, err
	}
	return entCustomerToBiz(row), nil
}

func (r *masterDataRepo) ListCustomers(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Customer, int, error) {
	query := r.data.postgres.Customer.Query()
	if filter.IDs != nil {
		query.Where(customer.IDIn(filter.IDs...))
	}
	if filter.Keyword != "" {
		query = query.Where(customer.Or(
			customer.CodeContains(filter.Keyword),
			customer.NameContains(filter.Keyword),
			customer.ShortNameContains(filter.Keyword),
			customer.DefaultPaymentMethodContains(filter.Keyword),
			customer.CountryRegionContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(customer.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(customer.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(customer.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entCustomersToBiz(rows), total, nil
}

func (r *masterDataRepo) SetCustomerActive(ctx context.Context, id int, active bool) (*biz.Customer, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.Customer, error) {
		previous, err := client.Customer.Query().Where(customer.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrCustomerNotFound
		}
		if err != nil {
			return nil, err
		}
		row, err := client.Customer.UpdateOneID(id).SetIsActive(active).Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrCustomerNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "customer", row.ID, row.Code, "", customerSnapshot(previous), customerSnapshot(row)); err != nil {
			return nil, err
		}
		return entCustomerToBiz(row), nil
	})
}

func (r *masterDataRepo) CustomerExists(ctx context.Context, id int) (bool, error) {
	return r.data.postgres.Customer.Query().Where(customer.ID(id)).Exist(ctx)
}

func (r *masterDataRepo) CreateSupplier(ctx context.Context, in *biz.SupplierMutation) (*biz.Supplier, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	row, err := createSupplierWithClient(ctx, tx.Client(), r.data.sqlDialect, in)
	if err != nil {
		return nil, err
	}

	row, err = tx.Supplier.Query().Where(supplier.ID(row.ID)).WithProcessCapabilities().Only(ctx)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entSupplierToBiz(row), nil
}

func (r *masterDataRepo) UpdateSupplier(ctx context.Context, id int, in *biz.SupplierMutation) (*biz.Supplier, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	row, err := updateSupplierWithClient(ctx, tx.Client(), r.data.sqlDialect, id, in)
	if err != nil {
		return nil, err
	}

	row, err = tx.Supplier.Query().Where(supplier.ID(row.ID)).WithProcessCapabilities().Only(ctx)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entSupplierToBiz(row), nil
}

func (r *masterDataRepo) SaveSupplierWithContacts(ctx context.Context, id int, in *biz.SupplierMutation, contacts []*biz.ContactSaveMutation) (*biz.SupplierWithContacts, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()

	var supplierRow *ent.Supplier
	if id > 0 {
		supplierRow, err = updateSupplierWithClient(ctx, tx.Client(), r.data.sqlDialect, id, in)
	} else {
		supplierRow, err = createSupplierWithClient(ctx, tx.Client(), r.data.sqlDialect, in)
	}
	if err != nil {
		return nil, err
	}
	savedContacts, err := saveContactsForOwner(ctx, tx.Client(), biz.ContactOwnerSupplier, supplierRow.ID, contacts)
	if err != nil {
		return nil, err
	}
	supplierRow, err = tx.Supplier.Query().Where(supplier.ID(supplierRow.ID)).WithProcessCapabilities().Only(ctx)
	if err != nil {
		return nil, err
	}
	out := &biz.SupplierWithContacts{
		Supplier: entSupplierToBiz(supplierRow),
		Contacts: savedContacts,
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *masterDataRepo) GetSupplier(ctx context.Context, id int) (*biz.Supplier, error) {
	row, err := r.data.postgres.Supplier.Query().Where(supplier.ID(id)).WithProcessCapabilities().Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrSupplierNotFound
		}
		return nil, err
	}
	return entSupplierToBiz(row), nil
}

func (r *masterDataRepo) ListSuppliers(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Supplier, int, error) {
	query := r.data.postgres.Supplier.Query()
	if filter.IDs != nil {
		query.Where(supplier.IDIn(filter.IDs...))
	}
	if filter.Keyword != "" {
		query = query.Where(supplier.Or(
			supplier.CodeContains(filter.Keyword),
			supplier.NameContains(filter.Keyword),
			supplier.ShortNameContains(filter.Keyword),
			supplier.AddressContains(filter.Keyword),
			supplier.DefaultPaymentMethodContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(supplier.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(supplier.IsActive(true))
	}
	if len(filter.SupplierTypes) > 0 {
		query = query.Where(supplier.SupplierTypeIn(filter.SupplierTypes...))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.WithProcessCapabilities().Order(ent.Desc(supplier.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	items := entSuppliersToBiz(rows)
	if err := r.populateSupplierPrimaryContacts(ctx, items); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func (r *masterDataRepo) populateSupplierPrimaryContacts(ctx context.Context, suppliers []*biz.Supplier) error {
	ownerIDs := make([]int, 0, len(suppliers))
	supplierByID := make(map[int]*biz.Supplier, len(suppliers))
	for _, item := range suppliers {
		if item == nil || item.ID <= 0 {
			continue
		}
		ownerIDs = append(ownerIDs, item.ID)
		supplierByID[item.ID] = item
	}
	if len(ownerIDs) == 0 {
		return nil
	}
	rows, err := r.data.postgres.Contact.Query().
		Where(
			contact.OwnerType(biz.ContactOwnerSupplier),
			contact.OwnerIDIn(ownerIDs...),
			contact.IsActive(true),
		).
		Order(ent.Desc(contact.FieldIsPrimary), ent.Asc(contact.FieldID)).
		All(ctx)
	if err != nil {
		return err
	}
	for _, row := range rows {
		item := supplierByID[row.OwnerID]
		if item == nil || item.PrimaryContact != nil {
			continue
		}
		item.PrimaryContact = entContactToBiz(row)
	}
	return nil
}

func (r *masterDataRepo) SetSupplierActive(ctx context.Context, id int, active bool) (*biz.Supplier, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	previous, err := tx.Supplier.Query().Where(supplier.ID(id), masterDataUpdateLock).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrSupplierNotFound
	}
	if err != nil {
		return nil, err
	}
	row, err := tx.Supplier.UpdateOneID(id).SetIsActive(active).Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrSupplierNotFound
		}
		return nil, err
	}
	row, err = tx.Supplier.Query().Where(supplier.ID(row.ID)).WithProcessCapabilities().Only(ctx)
	if err != nil {
		return nil, err
	}
	if err := syncSupplierPayableTasks(ctx, tx.Client(), row); err != nil {
		return nil, err
	}
	if err := appendMasterChange(ctx, tx.Client(), "supplier", row.ID, row.Code, "", supplierSnapshot(previous), supplierSnapshot(row)); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entSupplierToBiz(row), nil
}

func (r *masterDataRepo) SupplierExists(ctx context.Context, id int) (bool, error) {
	return r.data.postgres.Supplier.Query().Where(supplier.ID(id)).Exist(ctx)
}

func (r *masterDataRepo) CreateMaterial(ctx context.Context, in *biz.MaterialMutation) (_ *biz.Material, resultErr error) {
	defer func() { resultErr = mapInventoryPersistenceError(resultErr, biz.ErrMaterialIdentityConflict) }()
	if err := r.validateMaterialSupplier(ctx, in.SupplierID); err != nil {
		return nil, err
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if err := validateMaterialWarehouseChange(ctx, tx.Client(), nil, in); err != nil {
		return nil, err
	}
	row, err := tx.Client().Material.Create().
		SetNillableSupplierID(in.SupplierID).
		SetCode(in.Code).
		SetStockCategory(in.StockCategory).
		SetNillableDefaultWarehouseID(in.DefaultWarehouseID).
		SetName(in.Name).
		SetNillableSupplierItemNo(in.SupplierItemNo).
		SetNillableCategory(in.Category).
		SetNillableSpec(in.Spec).
		SetNillableColor(in.Color).
		SetDefaultUnitID(in.DefaultUnitID).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := appendMasterChange(ctx, tx.Client(), "material", row.ID, row.Code, "", nil, materialSnapshot(row)); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return r.GetMaterial(ctx, row.ID)
}

func (r *masterDataRepo) UpdateMaterial(ctx context.Context, id int, in *biz.MaterialMutation) (_ *biz.Material, resultErr error) {
	defer func() { resultErr = mapInventoryPersistenceError(resultErr, biz.ErrMaterialIdentityConflict) }()
	if err := r.validateMaterialSupplier(ctx, in.SupplierID); err != nil {
		return nil, err
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	previous, err := tx.Material.Query().Where(material.ID(id), masterDataUpdateLock).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrMaterialNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := validateMaterialWarehouseChange(ctx, tx.Client(), previous, in); err != nil {
		return nil, err
	}
	update := tx.Client().Material.UpdateOneID(id).
		SetCode(in.Code).
		SetStockCategory(in.StockCategory).
		SetName(in.Name).
		SetDefaultUnitID(in.DefaultUnitID)
	replaceOptional(in.DefaultWarehouseID, update.SetDefaultWarehouseID, update.ClearDefaultWarehouseID)
	replaceOptional(in.SupplierID, update.SetSupplierID, update.ClearSupplierID)
	replaceOptional(in.SupplierItemNo, update.SetSupplierItemNo, update.ClearSupplierItemNo)
	replaceOptional(in.Category, update.SetCategory, update.ClearCategory)
	replaceOptional(in.Spec, update.SetSpec, update.ClearSpec)
	replaceOptional(in.Color, update.SetColor, update.ClearColor)
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrMaterialNotFound
		}
		return nil, err
	}
	if err := appendMasterChange(ctx, tx.Client(), "material", row.ID, row.Code, "", materialSnapshot(previous), materialSnapshot(row)); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return r.GetMaterial(ctx, row.ID)
}

func (r *masterDataRepo) GetMaterial(ctx context.Context, id int) (*biz.Material, error) {
	row, err := r.data.postgres.Material.Query().Where(material.ID(id)).WithSupplier().Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrMaterialNotFound
		}
		return nil, err
	}
	return entMaterialToBiz(row), nil
}

func (r *masterDataRepo) ListMaterials(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Material, int, error) {
	query := r.data.postgres.Material.Query()
	if filter.PurchaseSupplierID > 0 {
		query.Where(material.Or(material.SupplierID(filter.PurchaseSupplierID), material.SupplierIDIsNil()))
	}
	if filter.IDs != nil {
		query.Where(material.IDIn(filter.IDs...))
	}
	if filter.StockCategory != "" {
		query.Where(material.StockCategory(filter.StockCategory))
	}
	if filter.Keyword != "" {
		query = query.Where(material.Or(
			material.CodeContains(filter.Keyword),
			material.NameContains(filter.Keyword),
			material.SupplierItemNoContainsFold(filter.Keyword),
			material.HasSupplierWith(supplier.NameContainsFold(filter.Keyword)),
			material.CategoryContains(filter.Keyword),
			material.SpecContains(filter.Keyword),
			material.ColorContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(material.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(material.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.WithSupplier().Order(ent.Desc(material.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entMaterialsToBiz(rows), total, nil
}

func (r *masterDataRepo) validateMaterialSupplier(ctx context.Context, id *int) error {
	if id == nil {
		return nil
	}
	exists, err := r.data.postgres.Supplier.Query().Where(supplier.ID(*id), supplier.IsActive(true)).Exist(ctx)
	if err != nil {
		return err
	}
	if !exists {
		return biz.ErrSupplierNotFound
	}
	return nil
}

func (r *masterDataRepo) SetMaterialActive(ctx context.Context, id int, active bool) (*biz.Material, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.Material, error) {
		previous, err := client.Material.Query().Where(material.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrMaterialNotFound
		}
		if err != nil {
			return nil, err
		}
		row, err := client.Material.UpdateOneID(id).SetIsActive(active).Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrMaterialNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "material", row.ID, row.Code, "", materialSnapshot(previous), materialSnapshot(row)); err != nil {
			return nil, err
		}
		return entMaterialToBiz(row), nil
	})
}

func (r *masterDataRepo) ListUnits(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Unit, int, error) {
	query := r.data.postgres.Unit.Query()
	if filter.IDs != nil {
		query.Where(unit.IDIn(filter.IDs...))
	}
	if filter.Keyword != "" {
		query = query.Where(unit.Or(
			unit.CodeContainsFold(filter.Keyword),
			unit.NameContainsFold(filter.Keyword),
			unit.NameEQ(unitpolicy.CanonicalLabel(filter.Keyword)),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(unit.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(unit.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(unit.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entUnitsToBiz(rows), total, nil
}

func (r *masterDataRepo) ListWarehouses(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Warehouse, int, error) {
	return r.listWarehouses(ctx, filter, biz.WarehouseDataScope{Mode: biz.DataScopeModeAll})
}

func (r *masterDataRepo) ListWarehousesForAccess(ctx context.Context, filter biz.MasterDataFilter, scope biz.WarehouseDataScope) ([]*biz.Warehouse, int, error) {
	return r.listWarehouses(ctx, filter, biz.NormalizeWarehouseDataScope(scope))
}

func (r *masterDataRepo) listWarehouses(ctx context.Context, filter biz.MasterDataFilter, scope biz.WarehouseDataScope) ([]*biz.Warehouse, int, error) {
	query := r.data.postgres.Warehouse.Query()
	if filter.IDs != nil {
		query.Where(warehouse.IDIn(filter.IDs...))
	}
	if len(filter.WarehouseTypes) > 0 {
		query.Where(warehouse.TypeIn(filter.WarehouseTypes...))
	}
	switch scope.Mode {
	case biz.DataScopeModeAssigned:
		query = query.Where(warehouse.IDIn(scope.WarehouseIDs...))
	case biz.DataScopeModeAll:
	default:
		return []*biz.Warehouse{}, 0, nil
	}
	if filter.Keyword != "" {
		query = query.Where(warehouse.Or(
			warehouse.CodeContains(filter.Keyword),
			warehouse.NameContains(filter.Keyword),
			warehouse.TypeContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(warehouse.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(warehouse.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(warehouse.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entWarehousesToBiz(rows), total, nil
}

func (r *masterDataRepo) CreateProcess(ctx context.Context, in *biz.ProcessMutation) (*biz.Process, error) {
	sortOrder := 10
	latest, err := r.data.postgres.Process.Query().
		Order(ent.Desc(process.FieldSortOrder), ent.Desc(process.FieldID)).
		First(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}
	if latest != nil {
		sortOrder = latest.SortOrder
		if sortOrder <= int(^uint(0)>>1)-10 {
			sortOrder += 10
		}
	}
	row, err := r.data.postgres.Process.Create().
		SetCode(in.Code).
		SetName(in.Name).
		SetNillableCategory(in.Category).
		SetNillableProductionRouteOperationCode(in.ProductionRouteOperationCode).
		SetOutsourcingEnabled(in.OutsourcingEnabled).
		SetInhouseEnabled(in.InhouseEnabled).
		SetSortOrder(sortOrder).
		SetNillableNote(in.Note).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	return entProcessToBiz(row), nil
}

func (r *masterDataRepo) UpdateProcess(ctx context.Context, id int, in *biz.ProcessMutation) (*biz.Process, error) {
	update := r.data.postgres.Process.UpdateOneID(id).
		SetCode(in.Code).
		SetName(in.Name).
		SetOutsourcingEnabled(in.OutsourcingEnabled).
		SetInhouseEnabled(in.InhouseEnabled)
	replaceOptional(in.ProductionRouteOperationCode, update.SetProductionRouteOperationCode, update.ClearProductionRouteOperationCode)
	replaceOptional(in.Category, update.SetCategory, update.ClearCategory)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrProcessNotFound
		}
		return nil, err
	}
	return entProcessToBiz(row), nil
}

func (r *masterDataRepo) GetProcess(ctx context.Context, id int) (*biz.Process, error) {
	row, err := r.data.postgres.Process.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrProcessNotFound
		}
		return nil, err
	}
	return entProcessToBiz(row), nil
}

func (r *masterDataRepo) ListProcesses(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Process, int, error) {
	query := r.data.postgres.Process.Query()
	if filter.IDs != nil {
		query.Where(process.IDIn(filter.IDs...))
	}
	if filter.Keyword != "" {
		query = query.Where(process.Or(
			process.CodeContains(filter.Keyword),
			process.NameContains(filter.Keyword),
			process.CategoryContains(filter.Keyword),
			process.ProductionRouteOperationCodeContains(filter.Keyword),
			process.NoteContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(process.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(process.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Asc(process.FieldSortOrder), ent.Asc(process.FieldID)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entProcessesToBiz(rows), total, nil
}

func (r *masterDataRepo) SetProcessActive(ctx context.Context, id int, active bool) (*biz.Process, error) {
	row, err := r.data.postgres.Process.UpdateOneID(id).SetIsActive(active).Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrProcessNotFound
		}
		return nil, err
	}
	return entProcessToBiz(row), nil
}

func (r *masterDataRepo) UnitIsActive(ctx context.Context, id int) (bool, error) {
	return r.data.unitIsActive(ctx, id)
}

func (r *masterDataRepo) CreateProduct(ctx context.Context, in *biz.ProductMutation) (*biz.Product, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.Product, error) {
		row, err := client.Product.Create().
			SetCode(in.Code).
			SetName(in.Name).
			SetNillableStyleNo(in.StyleNo).
			SetNillableCustomerStyleNo(in.CustomerStyleNo).
			SetNillableEnglishName(in.EnglishName).
			SetNillableHsCode(in.HSCode).
			SetNillableUnitNetWeightG(in.UnitNetWeightG).
			SetDefaultUnitID(in.DefaultUnitID).
			Save(ctx)
		if err != nil {
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product", row.ID, row.Code, "", nil, productSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductToBiz(row), nil
	})
}

func (r *masterDataRepo) UpdateProduct(ctx context.Context, id int, in *biz.ProductMutation) (*biz.Product, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.Product, error) {
		previous, err := client.Product.Query().Where(product.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductNotFound
		}
		if err != nil {
			return nil, err
		}
		update := client.Product.UpdateOneID(id).
			SetCode(in.Code).
			SetName(in.Name).
			SetDefaultUnitID(in.DefaultUnitID)
		replaceOptional(in.StyleNo, update.SetStyleNo, update.ClearStyleNo)
		replaceOptional(in.CustomerStyleNo, update.SetCustomerStyleNo, update.ClearCustomerStyleNo)
		replaceOptional(in.EnglishName, update.SetEnglishName, update.ClearEnglishName)
		replaceOptional(in.HSCode, update.SetHsCode, update.ClearHsCode)
		replaceOptional(in.UnitNetWeightG, update.SetUnitNetWeightG, update.ClearUnitNetWeightG)
		row, err := update.Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrProductNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product", row.ID, row.Code, "", productSnapshot(previous), productSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductToBiz(row), nil
	})
}

func (r *masterDataRepo) GetProduct(ctx context.Context, id int) (*biz.Product, error) {
	row, err := r.data.postgres.Product.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductNotFound
		}
		return nil, err
	}
	return entProductToBiz(row), nil
}

func (r *masterDataRepo) ListProducts(ctx context.Context, filter biz.MasterDataFilter) ([]*biz.Product, int, error) {
	query := r.data.postgres.Product.Query()
	if filter.IDs != nil {
		query.Where(product.IDIn(filter.IDs...))
	}
	if filter.Keyword != "" {
		query = query.Where(product.Or(
			product.CodeContains(filter.Keyword),
			product.NameContains(filter.Keyword),
			product.StyleNoContains(filter.Keyword),
			product.CustomerStyleNoContains(filter.Keyword),
			product.EnglishNameContains(filter.Keyword),
			product.HsCodeContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(product.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(product.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(product.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entProductsToBiz(rows), total, nil
}

func (r *masterDataRepo) SetProductActive(ctx context.Context, id int, active bool) (*biz.Product, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.Product, error) {
		previous, err := client.Product.Query().Where(product.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductNotFound
		}
		if err != nil {
			return nil, err
		}
		row, err := client.Product.UpdateOneID(id).SetIsActive(active).Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrProductNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product", row.ID, row.Code, "", productSnapshot(previous), productSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductToBiz(row), nil
	})
}

func (r *masterDataRepo) ProductIsActive(ctx context.Context, id int) (bool, error) {
	return r.data.productIsActive(ctx, id)
}

func (r *masterDataRepo) CreateProductSKU(ctx context.Context, in *biz.ProductSKUMutation) (*biz.ProductSKU, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.ProductSKU, error) {
		create := client.ProductSKU.Create().
			SetProductID(in.ProductID).
			SetSkuCode(in.SKUCode).
			SetNillableSkuName(in.SKUName).
			SetNillableBarcode(in.Barcode).
			SetNillableCustomerSku(in.CustomerSKU).
			SetNillableColor(in.Color).
			SetNillableColorNo(in.ColorNo).
			SetNillableSize(in.Size).
			SetNillablePackagingVersion(in.PackagingVersion).
			SetNillableDefaultUnitID(in.DefaultUnitID).
			SetNillableUnitNetWeightG(in.UnitNetWeightG)
		row, err := create.Save(ctx)
		if err != nil {
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product_sku", row.ID, row.SkuCode, "", nil, skuSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductSKUToBiz(row), nil
	})
}

func (r *masterDataRepo) UpdateProductSKU(ctx context.Context, id int, in *biz.ProductSKUMutation) (*biz.ProductSKU, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.ProductSKU, error) {
		previous, err := client.ProductSKU.Query().Where(productsku.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductSKUNotFound
		}
		if err != nil {
			return nil, err
		}
		update := client.ProductSKU.UpdateOneID(id).
			SetSkuCode(in.SKUCode)
		replaceOptional(in.SKUName, update.SetSkuName, update.ClearSkuName)
		replaceOptional(in.Barcode, update.SetBarcode, update.ClearBarcode)
		replaceOptional(in.CustomerSKU, update.SetCustomerSku, update.ClearCustomerSku)
		replaceOptional(in.Color, update.SetColor, update.ClearColor)
		replaceOptional(in.ColorNo, update.SetColorNo, update.ClearColorNo)
		replaceOptional(in.Size, update.SetSize, update.ClearSize)
		replaceOptional(in.PackagingVersion, update.SetPackagingVersion, update.ClearPackagingVersion)
		replaceOptional(in.DefaultUnitID, update.SetDefaultUnitID, update.ClearDefaultUnitID)
		replaceOptional(in.UnitNetWeightG, update.SetUnitNetWeightG, update.ClearUnitNetWeightG)
		row, err := update.Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrProductSKUNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product_sku", row.ID, row.SkuCode, "", skuSnapshot(previous), skuSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductSKUToBiz(row), nil
	})
}

func (r *masterDataRepo) GetProductSKU(ctx context.Context, id int) (*biz.ProductSKU, error) {
	row, err := r.data.postgres.ProductSKU.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductSKUNotFound
		}
		return nil, err
	}
	return entProductSKUToBiz(row), nil
}

func (r *masterDataRepo) ListProductSKUs(ctx context.Context, filter biz.ProductSKUFilter) ([]*biz.ProductSKU, int, error) {
	query := r.data.postgres.ProductSKU.Query()
	if filter.IDs != nil {
		query.Where(productsku.IDIn(filter.IDs...))
	}
	if filter.ProductID > 0 {
		query = query.Where(productsku.ProductID(filter.ProductID))
	}
	if filter.Keyword != "" {
		query = query.Where(productsku.Or(
			productsku.SkuCodeContains(filter.Keyword),
			productsku.SkuNameContains(filter.Keyword),
			productsku.BarcodeContains(filter.Keyword),
			productsku.CustomerSkuContains(filter.Keyword),
			productsku.ColorContains(filter.Keyword),
			productsku.ColorNoContains(filter.Keyword),
			productsku.SizeContains(filter.Keyword),
			productsku.PackagingVersionContains(filter.Keyword),
		))
	}
	if active, scoped := biz.LifecycleActiveState(filter.LifecycleScope); scoped {
		query = query.Where(productsku.IsActive(active))
	} else if filter.ActiveOnly {
		query = query.Where(productsku.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(productsku.FieldID)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entProductSKUsToBiz(rows), total, nil
}

func (r *masterDataRepo) SetProductSKUActive(ctx context.Context, id int, active bool) (*biz.ProductSKU, error) {
	return masterWrite(ctx, r, func(client *ent.Client) (*biz.ProductSKU, error) {
		previous, err := client.ProductSKU.Query().Where(productsku.ID(id), masterDataUpdateLock).Only(ctx)
		if ent.IsNotFound(err) {
			return nil, biz.ErrProductSKUNotFound
		}
		if err != nil {
			return nil, err
		}
		row, err := client.ProductSKU.UpdateOneID(id).SetIsActive(active).Save(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return nil, biz.ErrProductSKUNotFound
			}
			return nil, err
		}
		if err := appendMasterChange(ctx, client, "product_sku", row.ID, row.SkuCode, "", skuSnapshot(previous), skuSnapshot(row)); err != nil {
			return nil, err
		}
		return entProductSKUToBiz(row), nil
	})
}

func (r *masterDataRepo) CreateContact(ctx context.Context, in *biz.ContactMutation) (*biz.Contact, error) {
	if in.IsPrimary && biz.ContactPrimaryWriteRestricted(ctx) {
		return nil, biz.ErrForbidden
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()

	if in.IsPrimary {
		if _, err := tx.Contact.Update().
			Where(contact.OwnerType(in.OwnerType), contact.OwnerID(in.OwnerID), contact.IsPrimary(true)).
			SetIsPrimary(false).
			Save(ctx); err != nil {
			return nil, err
		}
	}
	row, err := tx.Contact.Create().
		SetOwnerType(in.OwnerType).
		SetOwnerID(in.OwnerID).
		SetName(in.Name).
		SetNillablePhone(in.Phone).
		SetNillableMobile(in.Mobile).
		SetNillableEmail(in.Email).
		SetNillableTitle(in.Title).
		SetIsPrimary(in.IsPrimary).
		SetNillableNote(in.Note).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	out := entContactToBiz(row)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *masterDataRepo) UpdateContact(ctx context.Context, id int, in *biz.ContactMutation) (*biz.Contact, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()

	if err := ensureContactOwner(ctx, tx.Client(), id, in.OwnerType, in.OwnerID); err != nil {
		return nil, err
	}
	restrictPrimary := biz.ContactPrimaryWriteRestricted(ctx)
	if in.IsPrimary && !restrictPrimary {
		if _, err := tx.Contact.Update().
			Where(contact.OwnerType(in.OwnerType), contact.OwnerID(in.OwnerID), contact.IDNEQ(id), contact.IsPrimary(true)).
			SetIsPrimary(false).
			Save(ctx); err != nil {
			return nil, err
		}
	}
	update := tx.Contact.UpdateOneID(id).
		SetName(in.Name).
		SetIsPrimary(in.IsPrimary)
	if restrictPrimary {
		update.Where(contact.IsPrimary(in.IsPrimary))
	}
	replaceOptional(in.Phone, update.SetPhone, update.ClearPhone)
	replaceOptional(in.Mobile, update.SetMobile, update.ClearMobile)
	replaceOptional(in.Email, update.SetEmail, update.ClearEmail)
	replaceOptional(in.Title, update.SetTitle, update.ClearTitle)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			if restrictPrimary {
				return nil, biz.ErrForbidden
			}
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	out := entContactToBiz(row)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *masterDataRepo) GetContact(ctx context.Context, id int) (*biz.Contact, error) {
	row, err := r.data.postgres.Contact.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	return entContactToBiz(row), nil
}

func (r *masterDataRepo) ListContactsByOwner(ctx context.Context, filter biz.ContactFilter) ([]*biz.Contact, int, error) {
	query := r.data.postgres.Contact.Query().
		Where(contact.OwnerType(filter.OwnerType), contact.OwnerID(filter.OwnerID))
	if filter.ActiveOnly {
		query = query.Where(contact.IsActive(true))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(ent.Desc(contact.FieldIsPrimary), ent.Asc(contact.FieldID)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}
	return entContactsToBiz(rows), total, nil
}

func (r *masterDataRepo) SetPrimaryContact(ctx context.Context, id int) (*biz.Contact, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()

	row, err := tx.Contact.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	if _, err := tx.Contact.Update().
		Where(contact.OwnerType(row.OwnerType), contact.OwnerID(row.OwnerID), contact.IDNEQ(row.ID), contact.IsPrimary(true)).
		SetIsPrimary(false).
		Save(ctx); err != nil {
		return nil, err
	}
	row, err = tx.Contact.UpdateOneID(row.ID).SetIsPrimary(true).SetIsActive(true).Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	out := entContactToBiz(row)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *masterDataRepo) DisableContact(ctx context.Context, id int) (*biz.Contact, error) {
	row, err := r.data.postgres.Contact.UpdateOneID(id).
		SetIsActive(false).
		SetIsPrimary(false).
		Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	return entContactToBiz(row), nil
}

func createCustomerWithClient(ctx context.Context, client *ent.Client, sqlDialect string, in *biz.CustomerMutation) (*ent.Customer, error) {
	if err := recordPaymentMethodUse(ctx, client, sqlDialect, in.DefaultPaymentMethod, nil); err != nil {
		return nil, err
	}

	row, err := client.Customer.Create().
		SetCode(in.Code).
		SetName(in.Name).
		SetNillableShortName(in.ShortName).
		SetNillableDefaultPaymentMethod(in.DefaultPaymentMethod).
		SetNillableDefaultPaymentTermDays(in.DefaultPaymentTermDays).
		SetNillableTaxNo(in.TaxNo).
		SetNillableCountryRegion(in.CountryRegion).
		SetNillableDefaultDeliveryRecipient(in.DefaultDeliveryRecipient).
		SetNillableDefaultDeliveryPhone(in.DefaultDeliveryPhone).
		SetNillableDefaultDeliveryAddress(in.DefaultDeliveryAddress).
		SetNillableNote(in.Note).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := appendMasterChange(ctx, client, "customer", row.ID, row.Code, "", nil, customerSnapshot(row)); err != nil {
		return nil, err
	}
	return row, nil
}

func updateCustomerWithClient(ctx context.Context, client *ent.Client, sqlDialect string, id int, in *biz.CustomerMutation) (*ent.Customer, error) {
	previous, err := client.Customer.Query().Where(customer.ID(id), masterDataUpdateLock).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrCustomerNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := recordPaymentMethodUse(ctx, client, sqlDialect, in.DefaultPaymentMethod, previous.DefaultPaymentMethod); err != nil {
		return nil, err
	}

	update := client.Customer.UpdateOneID(id).
		SetCode(in.Code).
		SetName(in.Name)
	replaceOptional(in.ShortName, update.SetShortName, update.ClearShortName)
	replaceOptional(in.DefaultPaymentMethod, update.SetDefaultPaymentMethod, update.ClearDefaultPaymentMethod)
	replaceOptional(in.DefaultPaymentTermDays, update.SetDefaultPaymentTermDays, update.ClearDefaultPaymentTermDays)
	replaceOptional(in.TaxNo, update.SetTaxNo, update.ClearTaxNo)
	replaceOptional(in.CountryRegion, update.SetCountryRegion, update.ClearCountryRegion)
	replaceOptional(in.DefaultDeliveryRecipient, update.SetDefaultDeliveryRecipient, update.ClearDefaultDeliveryRecipient)
	replaceOptional(in.DefaultDeliveryPhone, update.SetDefaultDeliveryPhone, update.ClearDefaultDeliveryPhone)
	replaceOptional(in.DefaultDeliveryAddress, update.SetDefaultDeliveryAddress, update.ClearDefaultDeliveryAddress)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrCustomerNotFound
		}
		return nil, err
	}
	if err := appendMasterChange(ctx, client, "customer", row.ID, row.Code, "", customerSnapshot(previous), customerSnapshot(row)); err != nil {
		return nil, err
	}
	return row, nil
}

func createSupplierWithClient(ctx context.Context, client *ent.Client, sqlDialect string, in *biz.SupplierMutation) (*ent.Supplier, error) {
	if err := recordPaymentMethodUse(ctx, client, sqlDialect, in.DefaultPaymentMethod, nil); err != nil {
		return nil, err
	}

	create := client.Supplier.Create().
		SetCode(in.Code).
		SetName(in.Name).
		SetNillableShortName(in.ShortName).
		SetNillableSupplierType(in.SupplierType).
		SetNillableAddress(in.Address).
		SetNillableTaxNo(in.TaxNo).
		SetDefaultPaymentTermDays(in.DefaultPaymentTermDays).
		SetNillableDefaultPaymentMethod(in.DefaultPaymentMethod).
		SetNillableDefaultInvoiceRequired(in.DefaultInvoiceRequired).
		SetNillableDefaultInvoiceCategory(in.DefaultInvoiceCategory).
		SetNillableNote(in.Note)
	if len(in.ProcessIDs) > 0 {
		create.AddProcessCapabilityIDs(in.ProcessIDs...)
	}
	row, err := create.Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := appendMasterChange(ctx, client, "supplier", row.ID, row.Code, "", nil, supplierSnapshot(row)); err != nil {
		return nil, err
	}
	return row, nil
}

func updateSupplierWithClient(ctx context.Context, client *ent.Client, sqlDialect string, id int, in *biz.SupplierMutation) (*ent.Supplier, error) {
	previous, err := client.Supplier.Query().Where(supplier.ID(id), masterDataUpdateLock).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrSupplierNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := recordPaymentMethodUse(ctx, client, sqlDialect, in.DefaultPaymentMethod, previous.DefaultPaymentMethod); err != nil {
		return nil, err
	}

	update := client.Supplier.UpdateOneID(id).
		SetCode(in.Code).
		SetName(in.Name).
		SetDefaultPaymentTermDays(in.DefaultPaymentTermDays)
	replaceOptional(in.ShortName, update.SetShortName, update.ClearShortName)
	replaceOptional(in.SupplierType, update.SetSupplierType, update.ClearSupplierType)
	replaceOptional(in.Address, update.SetAddress, update.ClearAddress)
	replaceOptional(in.TaxNo, update.SetTaxNo, update.ClearTaxNo)
	replaceOptional(in.DefaultPaymentMethod, update.SetDefaultPaymentMethod, update.ClearDefaultPaymentMethod)
	replaceOptional(in.DefaultInvoiceRequired, update.SetDefaultInvoiceRequired, update.ClearDefaultInvoiceRequired)
	replaceOptional(in.DefaultInvoiceCategory, update.SetDefaultInvoiceCategory, update.ClearDefaultInvoiceCategory)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
	if in.ProcessIDs != nil {
		update.ClearProcessCapabilities()
		if len(in.ProcessIDs) > 0 {
			update.AddProcessCapabilityIDs(in.ProcessIDs...)
		}
	}
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrSupplierNotFound
		}
		return nil, err
	}
	if err := appendMasterChange(ctx, client, "supplier", row.ID, row.Code, "", supplierSnapshot(previous), supplierSnapshot(row)); err != nil {
		return nil, err
	}
	return row, nil
}

func saveContactsForOwner(ctx context.Context, client *ent.Client, ownerType string, ownerID int, items []*biz.ContactSaveMutation) ([]*biz.Contact, error) {
	retainedIDs := make([]int, 0, len(items))
	restrictPrimary := biz.ContactPrimaryWriteRestricted(ctx)
	for _, item := range items {
		item.OwnerType = ownerType
		item.OwnerID = ownerID
		if item.ID > 0 {
			if err := ensureContactOwner(ctx, client, item.ID, ownerType, ownerID); err != nil {
				return nil, err
			}
			if item.IsPrimary && !restrictPrimary {
				if err := clearOtherPrimaryContacts(ctx, client, ownerType, ownerID, item.ID); err != nil {
					return nil, err
				}
			}
			row, err := updateContactWithClient(ctx, client, item.ID, &item.ContactMutation)
			if err != nil {
				return nil, err
			}
			retainedIDs = append(retainedIDs, row.ID)
			continue
		}
		if item.IsPrimary && restrictPrimary {
			return nil, biz.ErrForbidden
		}
		if item.IsPrimary {
			if err := clearOtherPrimaryContacts(ctx, client, ownerType, ownerID, 0); err != nil {
				return nil, err
			}
		}
		row, err := createContactWithClient(ctx, client, &item.ContactMutation)
		if err != nil {
			return nil, err
		}
		retainedIDs = append(retainedIDs, row.ID)
	}

	disableQuery := client.Contact.Update().
		Where(contact.OwnerType(ownerType), contact.OwnerID(ownerID), contact.IsActive(true))
	if len(retainedIDs) > 0 {
		disableQuery = disableQuery.Where(contact.IDNotIn(retainedIDs...))
	}
	if restrictPrimary {
		primary := client.Contact.Query().Where(
			contact.OwnerType(ownerType), contact.OwnerID(ownerID), contact.IsActive(true), contact.IsPrimary(true),
		)
		if len(retainedIDs) > 0 {
			primary.Where(contact.IDNotIn(retainedIDs...))
		}
		omitted, err := primary.Exist(ctx)
		if err != nil {
			return nil, err
		}
		if omitted {
			return nil, biz.ErrForbidden
		}
		disableQuery.Where(contact.IsPrimary(false))
	}
	if _, err := disableQuery.SetIsActive(false).SetIsPrimary(false).Save(ctx); err != nil {
		return nil, err
	}
	return listActiveContactsForOwner(ctx, client, ownerType, ownerID)
}

func ensureContactOwner(ctx context.Context, client *ent.Client, id int, ownerType string, ownerID int) error {
	exists, err := client.Contact.Query().
		Where(contact.ID(id), contact.OwnerType(ownerType), contact.OwnerID(ownerID)).
		Exist(ctx)
	if err != nil {
		return err
	}
	if !exists {
		return biz.ErrContactNotFound
	}
	return nil
}

func clearOtherPrimaryContacts(ctx context.Context, client *ent.Client, ownerType string, ownerID int, keepID int) error {
	query := client.Contact.Update().
		Where(contact.OwnerType(ownerType), contact.OwnerID(ownerID), contact.IsPrimary(true))
	if keepID > 0 {
		query = query.Where(contact.IDNEQ(keepID))
	}
	_, err := query.SetIsPrimary(false).Save(ctx)
	return err
}

func createContactWithClient(ctx context.Context, client *ent.Client, in *biz.ContactMutation) (*ent.Contact, error) {
	return client.Contact.Create().
		SetOwnerType(in.OwnerType).
		SetOwnerID(in.OwnerID).
		SetName(in.Name).
		SetNillablePhone(in.Phone).
		SetNillableMobile(in.Mobile).
		SetNillableEmail(in.Email).
		SetNillableTitle(in.Title).
		SetIsPrimary(in.IsPrimary).
		SetNillableNote(in.Note).
		Save(ctx)
}

func updateContactWithClient(ctx context.Context, client *ent.Client, id int, in *biz.ContactMutation) (*ent.Contact, error) {
	update := client.Contact.UpdateOneID(id).
		SetOwnerType(in.OwnerType).
		SetOwnerID(in.OwnerID).
		SetName(in.Name).
		SetIsPrimary(in.IsPrimary).
		SetIsActive(true)
	restrictPrimary := biz.ContactPrimaryWriteRestricted(ctx)
	if restrictPrimary {
		update.Where(contact.IsPrimary(in.IsPrimary))
	}
	replaceOptional(in.Phone, update.SetPhone, update.ClearPhone)
	replaceOptional(in.Mobile, update.SetMobile, update.ClearMobile)
	replaceOptional(in.Email, update.SetEmail, update.ClearEmail)
	replaceOptional(in.Title, update.SetTitle, update.ClearTitle)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			if restrictPrimary {
				return nil, biz.ErrForbidden
			}
			return nil, biz.ErrContactNotFound
		}
		return nil, err
	}
	return row, nil
}

func listActiveContactsForOwner(ctx context.Context, client *ent.Client, ownerType string, ownerID int) ([]*biz.Contact, error) {
	rows, err := client.Contact.Query().
		Where(contact.OwnerType(ownerType), contact.OwnerID(ownerID), contact.IsActive(true)).
		Order(ent.Desc(contact.FieldIsPrimary), ent.Asc(contact.FieldID)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	return entContactsToBiz(rows), nil
}

func entCustomerToBiz(row *ent.Customer) *biz.Customer {
	if row == nil {
		return nil
	}
	return &biz.Customer{
		ID:                       row.ID,
		Code:                     row.Code,
		Name:                     row.Name,
		ShortName:                row.ShortName,
		DefaultPaymentMethod:     row.DefaultPaymentMethod,
		DefaultPaymentTermDays:   row.DefaultPaymentTermDays,
		TaxNo:                    row.TaxNo,
		CountryRegion:            row.CountryRegion,
		DefaultDeliveryRecipient: row.DefaultDeliveryRecipient,
		DefaultDeliveryPhone:     row.DefaultDeliveryPhone,
		DefaultDeliveryAddress:   row.DefaultDeliveryAddress,
		IsActive:                 row.IsActive,
		Note:                     row.Note,
		CreatedAt:                row.CreatedAt,
		UpdatedAt:                row.UpdatedAt,
	}
}

func entCustomersToBiz(rows []*ent.Customer) []*biz.Customer {
	out := make([]*biz.Customer, 0, len(rows))
	for _, row := range rows {
		out = append(out, entCustomerToBiz(row))
	}
	return out
}

func entSupplierToBiz(row *ent.Supplier) *biz.Supplier {
	if row == nil {
		return nil
	}
	processIDs := make([]int, 0, len(row.Edges.ProcessCapabilities))
	for _, processItem := range row.Edges.ProcessCapabilities {
		if processItem != nil {
			processIDs = append(processIDs, processItem.ID)
		}
	}
	return &biz.Supplier{
		ID:                     row.ID,
		Code:                   row.Code,
		Name:                   row.Name,
		ShortName:              row.ShortName,
		SupplierType:           row.SupplierType,
		Address:                row.Address,
		TaxNo:                  row.TaxNo,
		DefaultPaymentTermDays: row.DefaultPaymentTermDays,
		DefaultPaymentMethod:   row.DefaultPaymentMethod,
		DefaultInvoiceRequired: row.DefaultInvoiceRequired,
		DefaultInvoiceCategory: row.DefaultInvoiceCategory,
		ProcessIDs:             processIDs,
		IsActive:               row.IsActive,
		Note:                   row.Note,
		CreatedAt:              row.CreatedAt,
		UpdatedAt:              row.UpdatedAt,
	}
}

func entSuppliersToBiz(rows []*ent.Supplier) []*biz.Supplier {
	out := make([]*biz.Supplier, 0, len(rows))
	for _, row := range rows {
		out = append(out, entSupplierToBiz(row))
	}
	return out
}

func entMaterialToBiz(row *ent.Material) *biz.Material {
	if row == nil {
		return nil
	}
	var supplierName *string
	if row.Edges.Supplier != nil {
		supplierName = &row.Edges.Supplier.Name
	}
	return &biz.Material{
		StockCategory:      row.StockCategory,
		DefaultWarehouseID: row.DefaultWarehouseID,
		SupplierID:         row.SupplierID,
		SupplierName:       supplierName,
		ID:                 row.ID,
		Code:               row.Code,
		Name:               row.Name,
		SupplierItemNo:     row.SupplierItemNo,
		Category:           row.Category,
		Spec:               row.Spec,
		Color:              row.Color,
		DefaultUnitID:      row.DefaultUnitID,
		IsActive:           row.IsActive,
		CreatedAt:          row.CreatedAt,
		UpdatedAt:          row.UpdatedAt,
	}
}

func entMaterialsToBiz(rows []*ent.Material) []*biz.Material {
	out := make([]*biz.Material, 0, len(rows))
	for _, row := range rows {
		out = append(out, entMaterialToBiz(row))
	}
	return out
}

func entUnitToBiz(row *ent.Unit) *biz.Unit {
	if row == nil {
		return nil
	}
	return &biz.Unit{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		Precision: row.Precision,
		IsActive:  row.IsActive,
		CreatedAt: row.CreatedAt,
		UpdatedAt: row.UpdatedAt,
	}
}

func entUnitsToBiz(rows []*ent.Unit) []*biz.Unit {
	out := make([]*biz.Unit, 0, len(rows))
	for _, row := range rows {
		out = append(out, entUnitToBiz(row))
	}
	return out
}

func entWarehouseToBiz(row *ent.Warehouse) *biz.Warehouse {
	if row == nil {
		return nil
	}
	return &biz.Warehouse{
		ID:        row.ID,
		Code:      row.Code,
		Name:      row.Name,
		Type:      row.Type,
		IsActive:  row.IsActive,
		CreatedAt: row.CreatedAt,
		UpdatedAt: row.UpdatedAt,
	}
}

func entWarehousesToBiz(rows []*ent.Warehouse) []*biz.Warehouse {
	out := make([]*biz.Warehouse, 0, len(rows))
	for _, row := range rows {
		out = append(out, entWarehouseToBiz(row))
	}
	return out
}

func entProcessToBiz(row *ent.Process) *biz.Process {
	if row == nil {
		return nil
	}
	return &biz.Process{
		ID:                           row.ID,
		Code:                         row.Code,
		Name:                         row.Name,
		Category:                     row.Category,
		ProductionRouteOperationCode: row.ProductionRouteOperationCode,
		OutsourcingEnabled:           row.OutsourcingEnabled,
		InhouseEnabled:               row.InhouseEnabled,
		SortOrder:                    row.SortOrder,
		Note:                         row.Note,
		IsActive:                     row.IsActive,
		CreatedAt:                    row.CreatedAt,
		UpdatedAt:                    row.UpdatedAt,
	}
}

func entProcessesToBiz(rows []*ent.Process) []*biz.Process {
	out := make([]*biz.Process, 0, len(rows))
	for _, row := range rows {
		out = append(out, entProcessToBiz(row))
	}
	return out
}

func entProductToBiz(row *ent.Product) *biz.Product {
	if row == nil {
		return nil
	}
	return &biz.Product{
		ID:              row.ID,
		Code:            row.Code,
		Name:            row.Name,
		StyleNo:         row.StyleNo,
		CustomerStyleNo: row.CustomerStyleNo,
		EnglishName:     row.EnglishName,
		HSCode:          row.HsCode,
		DefaultUnitID:   row.DefaultUnitID,
		UnitNetWeightG:  row.UnitNetWeightG,
		IsActive:        row.IsActive,
		CreatedAt:       row.CreatedAt,
		UpdatedAt:       row.UpdatedAt,
	}
}

func entProductsToBiz(rows []*ent.Product) []*biz.Product {
	out := make([]*biz.Product, 0, len(rows))
	for _, row := range rows {
		out = append(out, entProductToBiz(row))
	}
	return out
}

func entProductSKUToBiz(row *ent.ProductSKU) *biz.ProductSKU {
	if row == nil {
		return nil
	}
	return &biz.ProductSKU{
		ID:               row.ID,
		ProductID:        row.ProductID,
		SKUCode:          row.SkuCode,
		SKUName:          row.SkuName,
		Barcode:          row.Barcode,
		CustomerSKU:      row.CustomerSku,
		Color:            row.Color,
		ColorNo:          row.ColorNo,
		Size:             row.Size,
		PackagingVersion: row.PackagingVersion,
		DefaultUnitID:    row.DefaultUnitID,
		UnitNetWeightG:   row.UnitNetWeightG,
		IsActive:         row.IsActive,
		CreatedAt:        row.CreatedAt,
		UpdatedAt:        row.UpdatedAt,
	}
}

func entProductSKUsToBiz(rows []*ent.ProductSKU) []*biz.ProductSKU {
	out := make([]*biz.ProductSKU, 0, len(rows))
	for _, row := range rows {
		out = append(out, entProductSKUToBiz(row))
	}
	return out
}

func entContactToBiz(row *ent.Contact) *biz.Contact {
	if row == nil {
		return nil
	}
	return &biz.Contact{
		ID:        row.ID,
		OwnerType: row.OwnerType,
		OwnerID:   row.OwnerID,
		Name:      row.Name,
		Phone:     row.Phone,
		Mobile:    row.Mobile,
		Email:     row.Email,
		Title:     row.Title,
		IsPrimary: row.IsPrimary,
		IsActive:  row.IsActive,
		Note:      row.Note,
		CreatedAt: row.CreatedAt,
		UpdatedAt: row.UpdatedAt,
	}
}

func entContactsToBiz(rows []*ent.Contact) []*biz.Contact {
	out := make([]*biz.Contact, 0, len(rows))
	for _, row := range rows {
		out = append(out, entContactToBiz(row))
	}
	return out
}
