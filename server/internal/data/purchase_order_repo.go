package data

import (
	"context"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/processinstance"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/purchaseorderitem"
	"server/internal/data/model/ent/purchasereceipt"
	"server/internal/data/model/ent/purchasereceiptitem"

	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/sql"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

type purchaseOrderRepo struct {
	data *Data
	log  *log.Helper
}

func NewPurchaseOrderRepo(d *Data, logger log.Logger) *purchaseOrderRepo {
	return &purchaseOrderRepo{
		data: d,
		log:  log.NewHelper(log.With(logger, "module", "data.purchase_order_repo")),
	}
}

var _ biz.PurchaseOrderRepo = (*purchaseOrderRepo)(nil)
var _ biz.PurchaseOrderSubmitProcessCommandRepo = (*purchaseOrderRepo)(nil)
var _ biz.PurchaseOrderApproveProcessCommandRepo = (*purchaseOrderRepo)(nil)
var _ biz.PurchaseOrderRejectProcessCommandRepo = (*purchaseOrderRepo)(nil)
var _ biz.PurchaseOrderLifecycleActionRepo = (*purchaseOrderRepo)(nil)

func (r *purchaseOrderRepo) CreatePurchaseOrder(ctx context.Context, in *biz.PurchaseOrderMutation) (*biz.PurchaseOrder, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	if err := recordPaymentMethodUse(ctx, tx.Client(), r.data.sqlDialect, in.PaymentMethod, nil); err != nil {
		return nil, err
	}

	row, err := tx.PurchaseOrder.Create().
		SetPurchaseOrderNo(in.PurchaseOrderNo).
		SetSupplierID(in.SupplierID).
		SetCurrency(in.Currency).
		SetNillablePaymentTermDays(in.PaymentTermDays).
		SetNillablePaymentMethod(in.PaymentMethod).
		SetNillableInvoiceRequired(in.InvoiceRequired).
		SetNillableInvoiceCategory(in.InvoiceCategory).
		SetNillablePurchasePurpose(in.PurchasePurpose).
		SetNillableSupplierPurchaseOrderNo(in.SupplierPurchaseOrderNo).
		SetSupplierSnapshot(in.SupplierSnapshot).
		SetContractPartySnapshot(in.ContractPartySnapshot).
		SetPurchaseDate(in.PurchaseDate).
		SetNillableExpectedArrivalDate(in.ExpectedArrivalDate).
		SetNillableSupplierConfirmedArrivalDate(in.SupplierConfirmedArrivalDate).
		SetNillableDeliveryAddress(in.DeliveryAddress).
		SetLifecycleStatus(biz.PurchaseOrderStatusDraft).
		SetNillableNote(in.Note).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) UpdatePurchaseOrder(ctx context.Context, id int, in *biz.PurchaseOrderMutation) (*biz.PurchaseOrder, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	previous, err := tx.Client().PurchaseOrder.Get(ctx, id)
	if ent.IsNotFound(err) {
		return nil, biz.ErrPurchaseOrderNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := recordPaymentMethodUse(ctx, tx.Client(), r.data.sqlDialect, in.PaymentMethod, previous.PaymentMethod); err != nil {
		return nil, err
	}
	update := tx.PurchaseOrder.UpdateOneID(id).
		SetPurchaseOrderNo(in.PurchaseOrderNo).
		SetSupplierID(in.SupplierID).
		SetCurrency(in.Currency).
		SetNillablePaymentTermDays(in.PaymentTermDays).
		SetSupplierSnapshot(in.SupplierSnapshot).
		SetContractPartySnapshot(in.ContractPartySnapshot).
		SetPurchaseDate(in.PurchaseDate)
	if in.PaymentMethod == nil {
		update.ClearPaymentMethod()
	} else {
		update.SetPaymentMethod(*in.PaymentMethod)
	}
	if in.InvoiceRequired == nil {
		update.ClearInvoiceRequired()
	} else {
		update.SetInvoiceRequired(*in.InvoiceRequired)
	}
	if in.InvoiceCategory == nil {
		update.ClearInvoiceCategory()
	} else {
		update.SetInvoiceCategory(*in.InvoiceCategory)
	}
	if in.PurchasePurpose == nil {
		update.ClearPurchasePurpose()
	} else {
		update.SetPurchasePurpose(*in.PurchasePurpose)
	}
	if in.SupplierPurchaseOrderNo == nil {
		update.ClearSupplierPurchaseOrderNo()
	} else {
		update.SetSupplierPurchaseOrderNo(*in.SupplierPurchaseOrderNo)
	}
	if in.ExpectedArrivalDate == nil {
		update.ClearExpectedArrivalDate()
	} else {
		update.SetExpectedArrivalDate(*in.ExpectedArrivalDate)
	}
	if in.SupplierConfirmedArrivalDate == nil {
		update.ClearSupplierConfirmedArrivalDate()
	} else {
		update.SetSupplierConfirmedArrivalDate(*in.SupplierConfirmedArrivalDate)
	}
	if in.DeliveryAddress == nil {
		update.ClearDeliveryAddress()
	} else {
		update.SetDeliveryAddress(*in.DeliveryAddress)
	}
	if in.Note == nil {
		update.ClearNote()
	} else {
		update.SetNote(*in.Note)
	}
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if err := validatePurchaseOrderMaterialSuppliers(ctx, tx.Client(), id, in.SupplierID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) GetPurchaseOrder(ctx context.Context, id int) (*biz.PurchaseOrder, error) {
	row, err := r.data.postgres.PurchaseOrder.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) ListPurchaseOrders(ctx context.Context, filter biz.PurchaseOrderFilter) ([]*biz.PurchaseOrder, int, error) {
	client := r.data.postgres
	var snapshot *readSnapshot
	if filter.IncludeReceiptProgress {
		var err error
		snapshot, err = beginReadSnapshot(ctx, r.data)
		if err != nil {
			return nil, 0, err
		}
		defer snapshot.Rollback()
		client = snapshot.client
	}
	query := purchaseOrderListQuery(client, filter)
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(purchaseOrderSortOrder(filter), purchaseorder.ByID(sql.OrderDesc())).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}
	orders := entPurchaseOrdersToBiz(rows)
	if err := populatePurchaseOrderItemCounts(ctx, client, orders); err != nil {
		return nil, 0, err
	}
	if snapshot != nil {
		if err := r.populatePurchaseOrderReceiptSummaries(ctx, snapshot, orders, filter.ReceiptInspectionScope); err != nil {
			return nil, 0, err
		}
		if err := snapshot.Commit(); err != nil {
			return nil, 0, err
		}
	}
	return orders, total, nil
}

func purchaseOrderListQuery(client *ent.Client, filter biz.PurchaseOrderFilter) *ent.PurchaseOrderQuery {
	query := client.PurchaseOrder.Query()
	if filter.Purpose == "unclassified" {
		query = query.Where(purchaseorder.PurchasePurposeIsNil())
	} else if filter.Purpose != "" {
		query = query.Where(purchaseorder.PurchasePurpose(filter.Purpose))
	}
	if filter.ID > 0 {
		query = query.Where(purchaseorder.ID(filter.ID))
	}
	if filter.Keyword != "" {
		query = query.Where(purchaseorder.Or(
			businessDocumentKeyword("purchase", filter.Keyword),
			purchaseorder.PurchaseOrderNoContains(filter.Keyword),
			purchaseorder.SupplierPurchaseOrderNoContains(filter.Keyword),
		))
	}
	if filter.SupplierID > 0 {
		query = query.Where(purchaseorder.SupplierID(filter.SupplierID))
	}
	if filter.LifecycleStatus != "" {
		query = query.Where(purchaseorder.LifecycleStatus(filter.LifecycleStatus))
	} else if statuses := biz.LifecycleStatusesForScope(
		filter.LifecycleScope,
		[]string{biz.PurchaseOrderStatusDraft, biz.PurchaseOrderStatusSubmitted, biz.PurchaseOrderStatusApproved},
		[]string{biz.PurchaseOrderStatusClosed, biz.PurchaseOrderStatusCanceled},
	); len(statuses) > 0 {
		query = query.Where(purchaseorder.LifecycleStatusIn(statuses...))
	}
	if filter.DateField != "" {
		query = applyPurchaseOrderDateRange(query, filter)
	}
	return query
}

func (r *purchaseOrderRepo) CountPurchaseOrdersByStatus(ctx context.Context, filter biz.PurchaseOrderFilter) (map[string]int, error) {
	filter.LifecycleStatus = ""
	return scanBusinessStatusCounts(ctx, purchaseOrderListQuery(r.data.postgres, filter).
		GroupBy(purchaseorder.FieldLifecycleStatus).Aggregate(ent.Count()).Scan)
}

func populatePurchaseOrderItemCounts(ctx context.Context, client *ent.Client, orders []*biz.PurchaseOrder) error {
	orderIDs := make([]int, 0, len(orders))
	byID := make(map[int]*biz.PurchaseOrder, len(orders))
	for _, order := range orders {
		if order == nil {
			continue
		}
		count := 0
		order.ItemCount = &count
		orderIDs = append(orderIDs, order.ID)
		byID[order.ID] = order
	}
	if len(orderIDs) == 0 {
		return nil
	}

	var counts []struct {
		PurchaseOrderID int `json:"purchase_order_id,omitempty"`
		Count           int `json:"count,omitempty"`
	}
	if err := client.PurchaseOrderItem.Query().
		Where(purchaseorderitem.PurchaseOrderIDIn(orderIDs...)).
		GroupBy(purchaseorderitem.FieldPurchaseOrderID).
		Aggregate(ent.Count()).
		Scan(ctx, &counts); err != nil {
		return err
	}
	for _, count := range counts {
		if order := byID[count.PurchaseOrderID]; order != nil {
			itemCount := count.Count
			order.ItemCount = &itemCount
		}
	}
	return nil
}

func applyPurchaseOrderDateRange(query *ent.PurchaseOrderQuery, filter biz.PurchaseOrderFilter) *ent.PurchaseOrderQuery {
	switch filter.DateField {
	case "expected_arrival_date":
		if filter.DateFrom != nil {
			query = query.Where(purchaseorder.ExpectedArrivalDateGTE(*filter.DateFrom))
		}
		if filter.DateTo != nil {
			query = query.Where(purchaseorder.ExpectedArrivalDateLTE(*filter.DateTo))
		}
	default:
		if filter.DateFrom != nil {
			query = query.Where(purchaseorder.PurchaseDateGTE(*filter.DateFrom))
		}
		if filter.DateTo != nil {
			query = query.Where(purchaseorder.PurchaseDateLTE(*filter.DateTo))
		}
	}
	return query
}

func purchaseOrderSortOrder(filter biz.PurchaseOrderFilter) purchaseorder.OrderOption {
	options := []sql.OrderTermOption{}
	if filter.SortDirection == "desc" {
		options = append(options, sql.OrderDesc())
	}

	switch filter.SortBy {
	case "purchase_date":
		return purchaseorder.ByPurchaseDate(options...)
	case "expected_arrival_date":
		return purchaseorder.ByExpectedArrivalDate(options...)
	}
	return purchaseorder.ByUpdatedAt(options...)
}

func (r *purchaseOrderRepo) UpdatePurchaseOrderLifecycle(ctx context.Context, id int, lifecycleStatus string) (*biz.PurchaseOrder, error) {
	if lifecycleStatus == biz.PurchaseOrderStatusClosed || lifecycleStatus == biz.PurchaseOrderStatusCanceled {
		return r.settlePurchaseOrderLifecycle(ctx, id, lifecycleStatus)
	}
	allowedCurrent := purchaseOrderLifecyclePredecessors(lifecycleStatus)
	if len(allowedCurrent) == 0 {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	affected, err := tx.PurchaseOrder.Update().
		Where(
			purchaseorder.ID(id),
			purchaseorder.LifecycleStatusIn(allowedCurrent...),
		).
		SetLifecycleStatus(lifecycleStatus).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	row, err := tx.PurchaseOrder.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if affected == 0 && row.LifecycleStatus != lifecycleStatus {
		return nil, biz.ErrSourceOrderStateInvalid
	}
	if lifecycleStatus == biz.PurchaseOrderStatusSubmitted || lifecycleStatus == biz.PurchaseOrderStatusApproved {
		if err := validatePurchaseOrderMaterialSuppliers(ctx, tx.Client(), row.ID, row.SupplierID); err != nil {
			return nil, err
		}
	}
	if err := syncPurchaseOrderHandoffs(ctx, tx.Client(), id, 0); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) SubmitPurchaseOrderForProcessCommand(
	ctx context.Context,
	purchaseOrderID int,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
) (*biz.PurchaseOrder, error) {
	return r.updatePurchaseOrderForProcessCommand(
		ctx,
		purchaseOrderID,
		biz.PurchaseOrderStatusDraft,
		biz.PurchaseOrderStatusSubmitted,
		command,
		result,
		actorID,
	)
}

func (r *purchaseOrderRepo) ApprovePurchaseOrderForProcessCommand(
	ctx context.Context,
	purchaseOrderID int,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
) (*biz.PurchaseOrder, error) {
	return r.updatePurchaseOrderForProcessCommand(
		ctx,
		purchaseOrderID,
		biz.PurchaseOrderStatusSubmitted,
		biz.PurchaseOrderStatusApproved,
		command,
		result,
		actorID,
	)
}

func (r *purchaseOrderRepo) RejectPurchaseOrderForProcessCommand(
	ctx context.Context,
	purchaseOrderID int,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
	reason string,
) (*biz.PurchaseOrder, error) {
	reason = strings.TrimSpace(reason)
	if r == nil || r.data == nil || r.data.postgres == nil || purchaseOrderID <= 0 ||
		command == nil || result == nil || actorID <= 0 || reason == "" || len([]rune(reason)) > 255 {
		return nil, biz.ErrBadParam
	}
	record, err := biz.BuildProcessNodeDomainCommandResultRecord(command, result)
	if err != nil {
		return nil, err
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	query := tx.PurchaseOrder.Query().Where(purchaseorder.ID(purchaseOrderID))
	if r.data.sqlDialect == dialect.Postgres {
		query = query.Where(func(selector *sql.Selector) { selector.ForUpdate() })
	}
	current, err := query.Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if current.LifecycleStatus != biz.PurchaseOrderStatusSubmitted {
		return nil, biz.ErrSourceOrderStateInvalid
	}
	if err := validatePurchaseOrderSettlementDependencies(ctx, tx, purchaseOrderID, biz.PurchaseOrderStatusCanceled, true); err != nil {
		return nil, err
	}
	if _, err := tx.PurchaseOrderItem.Update().Where(
		purchaseorderitem.PurchaseOrderID(purchaseOrderID),
		purchaseorderitem.LineStatus(biz.PurchaseOrderItemStatusOpen),
	).SetLineStatus(biz.PurchaseOrderItemStatusCanceled).Save(ctx); err != nil {
		return nil, err
	}
	now := time.Now()
	row, err := tx.PurchaseOrder.UpdateOneID(purchaseOrderID).
		Where(purchaseorder.Version(current.Version), purchaseorder.LifecycleStatus(biz.PurchaseOrderStatusSubmitted)).
		SetLifecycleStatus(biz.PurchaseOrderStatusCanceled).
		SetVersion(current.Version + 1).
		SetSettlementAction(biz.SourceOrderSettlementActionWorkflowReject).
		ClearSettlementMode().
		SetSettlementReason(reason).
		SetSettledAt(now).
		SetSettledBy(actorID).
		Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderConflict
		}
		return nil, err
	}
	if err := markProcessDomainCommandEffectsCompensatedWithClient(
		ctx,
		tx.Client(),
		[]string{biz.ProcessDomainCommandPurchaseOrderSubmit, biz.ProcessDomainCommandPurchaseOrderApprove},
		"purchase_order",
		purchaseOrderID,
		reason,
		actorID,
	); err != nil {
		return nil, err
	}
	if err := recordDocumentTransition(ctx, tx.Client(), "purchase_order", row.ID, "reject", current.LifecycleStatus, row.LifecycleStatus, actorID, reason); err != nil {
		return nil, err
	}
	if _, err := recordProcessNodeDomainCommandResultWithClient(ctx, tx.Client(), record, actorID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) updatePurchaseOrderForProcessCommand(
	ctx context.Context,
	purchaseOrderID int,
	expectedStatus string,
	nextStatus string,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
) (*biz.PurchaseOrder, error) {
	if r == nil || r.data == nil || r.data.postgres == nil || purchaseOrderID <= 0 || command == nil || result == nil || actorID <= 0 {
		return nil, biz.ErrBadParam
	}
	record, err := biz.BuildProcessNodeDomainCommandResultRecord(command, result)
	if err != nil {
		return nil, err
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	query := tx.PurchaseOrder.Query().Where(purchaseorder.ID(purchaseOrderID))
	if r.data.sqlDialect == dialect.Postgres {
		query = query.Where(func(selector *sql.Selector) { selector.ForUpdate() })
	}
	current, err := query.Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if current.LifecycleStatus != expectedStatus {
		return nil, biz.ErrSourceOrderStateInvalid
	}
	if nextStatus == biz.PurchaseOrderStatusSubmitted || nextStatus == biz.PurchaseOrderStatusApproved {
		if err := validatePurchaseOrderMaterialSuppliers(ctx, tx.Client(), current.ID, current.SupplierID); err != nil {
			return nil, err
		}
	}
	row, err := tx.PurchaseOrder.UpdateOneID(purchaseOrderID).
		Where(purchaseorder.Version(current.Version), purchaseorder.LifecycleStatus(expectedStatus)).
		SetLifecycleStatus(nextStatus).
		SetVersion(current.Version + 1).
		Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderConflict
		}
		return nil, err
	}
	if nextStatus == biz.PurchaseOrderStatusSubmitted {
		items, err := tx.PurchaseOrderItem.Query().Where(purchaseorderitem.PurchaseOrderID(purchaseOrderID)).All(ctx)
		if err != nil {
			return nil, err
		}
		total := decimal.Zero
		complete := len(items) > 0
		for _, item := range items {
			if item.Amount == nil || item.Amount.IsNegative() {
				complete = false
				break
			}
			total = total.Add(*item.Amount)
		}
		var amount *decimal.Decimal
		if complete {
			amount = &total
		}
		if err := biz.ApplyOrderApprovalDecision(command, result, row.Currency, amount, row.Version); err != nil {
			return nil, err
		}
		record, err = biz.BuildProcessNodeDomainCommandResultRecord(command, result)
		if err != nil {
			return nil, err
		}
	}
	action := "submit"
	if nextStatus == biz.PurchaseOrderStatusApproved {
		action = "approve"
	}
	if err := recordDocumentTransition(ctx, tx.Client(), "purchase_order", row.ID, action, current.LifecycleStatus, row.LifecycleStatus, actorID, ""); err != nil {
		return nil, err
	}
	if _, err := recordProcessNodeDomainCommandResultWithClient(ctx, tx.Client(), record, actorID); err != nil {
		return nil, err
	}
	if err := syncPurchaseOrderHandoffs(ctx, tx.Client(), purchaseOrderID, actorID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) settlePurchaseOrderLifecycle(ctx context.Context, id int, lifecycleStatus string) (*biz.PurchaseOrder, error) {
	allowedCurrent := purchaseOrderLifecyclePredecessors(lifecycleStatus)
	if len(allowedCurrent) == 0 {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	query := tx.PurchaseOrder.Query().Where(purchaseorder.ID(id))
	if r.data.sqlDialect == dialect.Postgres {
		query = query.Where(func(selector *sql.Selector) { selector.ForUpdate() })
	}
	row, err := query.Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if row.LifecycleStatus == lifecycleStatus {
		return entPurchaseOrderToBiz(row), nil
	}
	if !containsString(allowedCurrent, row.LifecycleStatus) {
		return nil, biz.ErrSourceOrderStateInvalid
	}
	if err := validatePurchaseOrderSettlementDependencies(ctx, tx, id, lifecycleStatus, false); err != nil {
		return nil, err
	}
	row, err = tx.PurchaseOrder.UpdateOneID(id).SetLifecycleStatus(lifecycleStatus).Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := syncPurchaseOrderHandoffs(ctx, tx.Client(), id, 0); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func (r *purchaseOrderRepo) ApplyPurchaseOrderLifecycleAction(
	ctx context.Context,
	in *biz.SourceOrderLifecycleAction,
	lifecycleStatus string,
) (*biz.PurchaseOrder, error) {
	if r == nil || r.data == nil || r.data.postgres == nil || in == nil ||
		(lifecycleStatus != biz.PurchaseOrderStatusClosed && lifecycleStatus != biz.PurchaseOrderStatusCanceled) {
		return nil, biz.ErrBadParam
	}
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	replayed, err := resolveSourceOrderLifecycleActionReplay(ctx, tx.Client(), "purchase_order", in)
	if err != nil {
		return nil, err
	}
	if replayed {
		row, getErr := tx.PurchaseOrder.Get(ctx, in.ID)
		if getErr != nil {
			return nil, getErr
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		tx = nil
		return entPurchaseOrderToBiz(row), nil
	}
	query := tx.PurchaseOrder.Query().Where(purchaseorder.ID(in.ID))
	if r.data.sqlDialect == dialect.Postgres {
		query = query.Where(func(selector *sql.Selector) { selector.ForUpdate() })
	}
	current, err := query.Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		return nil, err
	}
	if replayed, err := resolveSourceOrderLifecycleActionReplay(ctx, tx.Client(), "purchase_order", in); err != nil {
		return nil, err
	} else if replayed {
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		tx = nil
		return entPurchaseOrderToBiz(current), nil
	}

	if current.Version != in.ExpectedVersion {
		return nil, biz.ErrPurchaseOrderConflict
	}
	if !biz.IsPurchaseOrderLifecycleTransitionAllowed(current.LifecycleStatus, lifecycleStatus) || current.LifecycleStatus == lifecycleStatus {
		return nil, biz.ErrSourceOrderStateInvalid
	}
	if err := validatePurchaseOrderSettlementDependencies(ctx, tx, in.ID, lifecycleStatus, lifecycleStatus == biz.PurchaseOrderStatusCanceled); err != nil {
		return nil, err
	}
	if lifecycleStatus == biz.PurchaseOrderStatusClosed && in.CloseMode == biz.SourceOrderCloseModeNormal {
		if err := validatePurchaseOrderFullyReceived(ctx, tx.Client(), in.ID); err != nil {
			return nil, err
		}
	}
	now := time.Now()
	lineStatus := biz.PurchaseOrderItemStatusClosed
	if lifecycleStatus == biz.PurchaseOrderStatusCanceled {
		lineStatus = biz.PurchaseOrderItemStatusCanceled
	}
	lineResults, err := purchaseOrderLifecycleLineResults(ctx, tx.Client(), in.ID, lineStatus)
	if err != nil {
		return nil, err
	}
	if _, err := tx.PurchaseOrderItem.Update().Where(
		purchaseorderitem.PurchaseOrderID(in.ID),
		purchaseorderitem.LineStatus(biz.PurchaseOrderItemStatusOpen),
	).SetLineStatus(lineStatus).Save(ctx); err != nil {
		return nil, err
	}
	update := tx.PurchaseOrder.UpdateOneID(in.ID).
		Where(purchaseorder.Version(in.ExpectedVersion), purchaseorder.LifecycleStatus(current.LifecycleStatus)).
		SetLifecycleStatus(lifecycleStatus).
		SetVersion(in.ExpectedVersion + 1).
		SetSettlementAction(in.ActionKey).
		SetSettledAt(now).
		SetSettledBy(in.ActorID)
	if in.CloseMode == "" {
		update.ClearSettlementMode()
	} else {
		update.SetSettlementMode(in.CloseMode)
	}
	if in.Reason == "" {
		update.ClearSettlementReason()
	} else {
		update.SetSettlementReason(in.Reason)
	}
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderConflict
		}
		return nil, err
	}
	if lifecycleStatus == biz.PurchaseOrderStatusCanceled {
		if err := markProcessDomainCommandEffectsCompensatedWithClient(
			ctx,
			tx.Client(),
			[]string{biz.ProcessDomainCommandPurchaseOrderSubmit, biz.ProcessDomainCommandPurchaseOrderApprove},
			"purchase_order",
			in.ID,
			in.Reason,
			in.ActorID,
		); err != nil {
			return nil, err
		}
		if err := resolveLinkedProcessForSourceCancellationWithClient(
			ctx, tx.Client(), biz.ProcessKeyMaterialSupply, "purchase_order", in.ID, in.Reason, in.ActorID,
		); err != nil {
			return nil, err
		}
	}
	if err := createSourceOrderLifecycleActionReceipt(ctx, tx.Client(), "purchase_order", current.LifecycleStatus, lifecycleStatus, in, lineResults); err != nil {
		return nil, err
	}
	if err := syncPurchaseOrderHandoffs(ctx, tx.Client(), in.ID, in.ActorID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entPurchaseOrderToBiz(row), nil
}

func validatePurchaseOrderFullyReceived(ctx context.Context, client *ent.Client, purchaseOrderID int) error {
	items, err := client.PurchaseOrderItem.Query().Where(
		purchaseorderitem.PurchaseOrderID(purchaseOrderID),
		purchaseorderitem.LineStatus(biz.PurchaseOrderItemStatusOpen),
	).All(ctx)
	if err != nil {
		return err
	}
	if len(items) == 0 {
		return nil
	}
	itemIDs := make([]int, 0, len(items))
	for _, item := range items {
		itemIDs = append(itemIDs, item.ID)
	}
	effective, err := purchaseOrderEffectiveReceivedQuantities(ctx, client, itemIDs, 0, 0)
	if err != nil {
		return err
	}
	for _, item := range items {
		if effective[item.ID].Cmp(item.PurchasedQuantity) < 0 {
			return biz.ErrSourceOrderNormalCloseIncomplete
		}
	}
	return nil
}

func purchaseOrderLifecycleLineResults(ctx context.Context, client *ent.Client, purchaseOrderID int, terminalStatus string) ([]map[string]any, error) {
	items, err := client.PurchaseOrderItem.Query().Where(
		purchaseorderitem.PurchaseOrderID(purchaseOrderID),
	).Order(ent.Asc(purchaseorderitem.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return []map[string]any{}, nil
	}
	itemIDs := make([]int, 0, len(items))
	for _, item := range items {
		itemIDs = append(itemIDs, item.ID)
	}
	fulfilledByItem, err := purchaseOrderEffectiveReceivedQuantities(ctx, client, itemIDs, 0, 0)
	if err != nil {
		return nil, err
	}
	results := make([]map[string]any, 0, len(items))
	for _, item := range items {
		finalStatus := item.LineStatus
		if finalStatus == biz.PurchaseOrderItemStatusOpen {
			finalStatus = terminalStatus
		}
		results = append(results, sourceOrderLineLifecycleResult(
			item.ID, item.PurchasedQuantity, fulfilledByItem[item.ID], finalStatus,
		))
	}
	return results, nil
}

func validatePurchaseOrderSettlementDependencies(ctx context.Context, tx *ent.Tx, purchaseOrderID int, lifecycleStatus string, resolveActiveProcess bool) error {
	receiptQuery := tx.PurchaseReceipt.Query().Where(
		purchasereceipt.HasItemsWith(
			purchasereceiptitem.HasPurchaseOrderItemWith(purchaseorderitem.PurchaseOrderID(purchaseOrderID)),
		),
	)
	switch lifecycleStatus {
	case biz.PurchaseOrderStatusClosed:
		receiptQuery = receiptQuery.Where(purchasereceipt.StatusNEQ(biz.PurchaseReceiptStatusCancelled), purchasereceipt.HasItemsWith(
			purchasereceiptitem.HasPurchaseOrderItemWith(purchaseorderitem.PurchaseOrderID(purchaseOrderID)), purchaseReceiptItemAwaitingInboundPredicate(),
		))
	case biz.PurchaseOrderStatusCanceled:
		receiptQuery = receiptQuery.Where(purchasereceipt.StatusNEQ(biz.PurchaseReceiptStatusCancelled))
	default:
		return biz.ErrBadParam
	}
	hasReceipt, err := receiptQuery.Exist(ctx)
	if err != nil {
		return err
	}
	if hasReceipt {
		if lifecycleStatus == biz.PurchaseOrderStatusClosed {
			return biz.ErrPurchaseOrderCloseDraftReceiptDependency
		}
		return biz.ErrPurchaseOrderCancelReceiptDependency
	}
	hasActiveProcess, err := tx.ProcessInstance.Query().Where(
		processinstance.ProcessKey(biz.ProcessKeyMaterialSupply),
		processinstance.BusinessRefType("purchase_order"),
		processinstance.BusinessRefID(purchaseOrderID),
		processinstance.Status(biz.ProcessStatusActive),
	).Exist(ctx)
	if err != nil {
		return err
	}
	if hasActiveProcess && !resolveActiveProcess {
		return biz.ErrPurchaseOrderLifecycleProcessDependency
	}
	return nil
}

func (r *purchaseOrderRepo) AddPurchaseOrderItem(ctx context.Context, in *biz.PurchaseOrderItemMutation) (*biz.PurchaseOrderItem, error) {
	if err := preparePurchaseItemPrintSnapshots(ctx, r.data.postgres, in, nil); err != nil {
		return nil, err
	}
	row, err := r.data.postgres.PurchaseOrderItem.Create().
		SetPurchaseOrderID(in.PurchaseOrderID).
		SetLineNo(in.LineNo).
		SetDisplayOrder(in.LineNo).
		SetMaterialID(in.MaterialID).
		SetUnitID(in.UnitID).
		SetNillableMaterialSpecSnapshot(in.MaterialSpecSnapshot).
		SetNillableSupplierItemNoSnapshot(in.SupplierItemNoSnapshot).
		SetNillableUnitNameSnapshot(in.UnitNameSnapshot).
		SetNillableMaterialCodeSnapshot(in.MaterialCodeSnapshot).
		SetNillableMaterialNameSnapshot(in.MaterialNameSnapshot).
		SetNillableColorSnapshot(in.ColorSnapshot).
		SetNillableProductOrderNoSnapshot(in.ProductOrderNoSnapshot).
		SetNillableProductNoSnapshot(in.ProductNoSnapshot).
		SetNillableProductNameSnapshot(in.ProductNameSnapshot).
		SetPurchasedQuantity(in.PurchasedQuantity).
		SetNillableUnitPrice(in.UnitPrice).
		SetNillableAmount(in.Amount).
		SetNillableExpectedArrivalDate(in.ExpectedArrivalDate).
		SetLineStatus(biz.PurchaseOrderItemStatusOpen).
		SetNillableNote(in.Note).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	return entPurchaseOrderItemToBiz(row), nil
}

func (r *purchaseOrderRepo) UpdatePurchaseOrderItem(ctx context.Context, id int, in *biz.PurchaseOrderItemMutation) (*biz.PurchaseOrderItem, error) {
	current, err := r.data.postgres.PurchaseOrderItem.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := preparePurchaseItemPrintSnapshots(ctx, r.data.postgres, in, current); err != nil {
		return nil, err
	}
	update := r.data.postgres.PurchaseOrderItem.UpdateOneID(id).
		SetPurchaseOrderID(in.PurchaseOrderID).
		SetLineNo(in.LineNo).
		SetMaterialID(in.MaterialID).
		SetUnitID(in.UnitID).
		SetPurchasedQuantity(in.PurchasedQuantity)
	if in.MaterialSpecSnapshot == nil {
		update.ClearMaterialSpecSnapshot()
	} else {
		update.SetMaterialSpecSnapshot(*in.MaterialSpecSnapshot)
	}
	if in.SupplierItemNoSnapshot == nil {
		update.ClearSupplierItemNoSnapshot()
	} else {
		update.SetSupplierItemNoSnapshot(*in.SupplierItemNoSnapshot)
	}
	if in.UnitNameSnapshot == nil {
		update.ClearUnitNameSnapshot()
	} else {
		update.SetUnitNameSnapshot(*in.UnitNameSnapshot)
	}
	if in.MaterialCodeSnapshot == nil {
		update.ClearMaterialCodeSnapshot()
	} else {
		update.SetMaterialCodeSnapshot(*in.MaterialCodeSnapshot)
	}
	if in.MaterialNameSnapshot == nil {
		update.ClearMaterialNameSnapshot()
	} else {
		update.SetMaterialNameSnapshot(*in.MaterialNameSnapshot)
	}
	if in.ColorSnapshot == nil {
		update.ClearColorSnapshot()
	} else {
		update.SetColorSnapshot(*in.ColorSnapshot)
	}
	if in.ProductOrderNoSnapshot == nil {
		update.ClearProductOrderNoSnapshot()
	} else {
		update.SetProductOrderNoSnapshot(*in.ProductOrderNoSnapshot)
	}
	if in.ProductNoSnapshot == nil {
		update.ClearProductNoSnapshot()
	} else {
		update.SetProductNoSnapshot(*in.ProductNoSnapshot)
	}
	if in.ProductNameSnapshot == nil {
		update.ClearProductNameSnapshot()
	} else {
		update.SetProductNameSnapshot(*in.ProductNameSnapshot)
	}
	if in.UnitPrice == nil {
		update.ClearUnitPrice()
	} else {
		update.SetUnitPrice(*in.UnitPrice)
	}
	if in.Amount == nil {
		update.ClearAmount()
	} else {
		update.SetAmount(*in.Amount)
	}
	if in.ExpectedArrivalDate == nil {
		update.ClearExpectedArrivalDate()
	} else {
		update.SetExpectedArrivalDate(*in.ExpectedArrivalDate)
	}
	if in.Note == nil {
		update.ClearNote()
	} else {
		update.SetNote(*in.Note)
	}
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderItemNotFound
		}
		return nil, err
	}
	return entPurchaseOrderItemToBiz(row), nil
}

func (r *purchaseOrderRepo) GetPurchaseOrderItem(ctx context.Context, id int) (*biz.PurchaseOrderItem, error) {
	row, err := r.data.postgres.PurchaseOrderItem.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderItemNotFound
		}
		return nil, err
	}
	items, err := purchaseOrderItemsWithEngineeringSource(ctx, r.data.postgres, row.PurchaseOrderID, []*biz.PurchaseOrderItem{entPurchaseOrderItemToBiz(row)})
	if err != nil {
		return nil, err
	}
	return items[0], nil
}

func (r *purchaseOrderRepo) UpdatePurchaseOrderItemStatus(ctx context.Context, id int, lineStatus string) (*biz.PurchaseOrderItem, error) {
	row, err := r.data.postgres.PurchaseOrderItem.UpdateOneID(id).
		SetLineStatus(lineStatus).
		Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderItemNotFound
		}
		return nil, err
	}
	return entPurchaseOrderItemToBiz(row), nil
}

func (r *purchaseOrderRepo) ListPurchaseOrderItems(ctx context.Context, filter biz.PurchaseOrderItemFilter) ([]*biz.PurchaseOrderItem, int, error) {
	query := r.data.postgres.PurchaseOrderItem.Query().
		Where(purchaseorderitem.PurchaseOrderID(filter.PurchaseOrderID))
	if filter.LineStatus != "" {
		query = query.Where(purchaseorderitem.LineStatus(filter.LineStatus))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := query.Order(sourceDocumentItemOrder(
		purchaseorderitem.FieldDisplayOrder,
		purchaseorderitem.FieldLineNo,
		purchaseorderitem.FieldID,
	)).
		Limit(filter.Limit).
		Offset(filter.Offset).
		All(ctx)
	if err != nil {
		return nil, 0, err
	}
	items, err := purchaseOrderItemsWithEngineeringSource(ctx, r.data.postgres, filter.PurchaseOrderID, entPurchaseOrderItemsToBiz(rows))
	if err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func (r *purchaseOrderRepo) SavePurchaseOrderWithItems(ctx context.Context, id int, in *biz.PurchaseOrderMutation, items []*biz.PurchaseOrderItemSaveMutation) (*biz.PurchaseOrderWithItems, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		if tx != nil {
			rollbackEntTx(ctx, tx, r.log)
		}
	}()
	var previousMethod *string
	if id > 0 {
		previous, err := tx.Client().PurchaseOrder.Get(ctx, id)
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderNotFound
		}
		if err != nil {
			return nil, err
		}
		previousMethod = previous.PaymentMethod
	}
	if err := recordPaymentMethodUse(ctx, tx.Client(), r.data.sqlDialect, in.PaymentMethod, previousMethod); err != nil {
		return nil, err
	}

	var orderRow *ent.PurchaseOrder
	if id > 0 {
		update := tx.PurchaseOrder.Update().
			Where(
				purchaseorder.ID(id),
				purchaseorder.LifecycleStatus(biz.PurchaseOrderStatusDraft),
				purchaseorder.Version(in.ExpectedVersion),
			).
			SetPurchaseOrderNo(in.PurchaseOrderNo).
			SetSupplierID(in.SupplierID).
			SetCurrency(in.Currency).
			SetNillablePaymentTermDays(in.PaymentTermDays).
			SetSupplierSnapshot(in.SupplierSnapshot).
			SetContractPartySnapshot(in.ContractPartySnapshot).
			SetPurchaseDate(in.PurchaseDate).
			SetVersion(in.ExpectedVersion + 1)
		if in.PaymentMethod == nil {
			update.ClearPaymentMethod()
		} else {
			update.SetPaymentMethod(*in.PaymentMethod)
		}
		if in.InvoiceRequired == nil {
			update.ClearInvoiceRequired()
		} else {
			update.SetInvoiceRequired(*in.InvoiceRequired)
		}
		if in.InvoiceCategory == nil {
			update.ClearInvoiceCategory()
		} else {
			update.SetInvoiceCategory(*in.InvoiceCategory)
		}
		if in.PurchasePurpose == nil {
			update.ClearPurchasePurpose()
		} else {
			update.SetPurchasePurpose(*in.PurchasePurpose)
		}
		if in.SupplierPurchaseOrderNo == nil {
			update.ClearSupplierPurchaseOrderNo()
		} else {
			update.SetSupplierPurchaseOrderNo(*in.SupplierPurchaseOrderNo)
		}
		if in.ExpectedArrivalDate == nil {
			update.ClearExpectedArrivalDate()
		} else {
			update.SetExpectedArrivalDate(*in.ExpectedArrivalDate)
		}
		if in.SupplierConfirmedArrivalDate == nil {
			update.ClearSupplierConfirmedArrivalDate()
		} else {
			update.SetSupplierConfirmedArrivalDate(*in.SupplierConfirmedArrivalDate)
		}
		if in.DeliveryAddress == nil {
			update.ClearDeliveryAddress()
		} else {
			update.SetDeliveryAddress(*in.DeliveryAddress)
		}
		if in.Note == nil {
			update.ClearNote()
		} else {
			update.SetNote(*in.Note)
		}
		affected, err := update.Save(ctx)
		if err != nil {
			return nil, err
		}
		if affected == 0 {
			current, err := tx.PurchaseOrder.Get(ctx, id)
			if err != nil {
				if ent.IsNotFound(err) {
					return nil, biz.ErrPurchaseOrderNotFound
				}
				return nil, err
			}
			if current.LifecycleStatus != biz.PurchaseOrderStatusDraft {
				return nil, biz.ErrSourceOrderStateInvalid
			}
			if current.Version != in.ExpectedVersion {
				return nil, biz.ErrPurchaseOrderConflict
			}
			return nil, biz.ErrPurchaseOrderConflict
		}
		orderRow, err = tx.PurchaseOrder.Get(ctx, id)
		if err != nil {
			return nil, err
		}
	} else {
		orderRow, err = tx.PurchaseOrder.Create().
			SetPurchaseOrderNo(in.PurchaseOrderNo).
			SetSupplierID(in.SupplierID).
			SetCurrency(in.Currency).
			SetNillablePaymentTermDays(in.PaymentTermDays).
			SetNillablePaymentMethod(in.PaymentMethod).
			SetNillableInvoiceRequired(in.InvoiceRequired).
			SetNillableInvoiceCategory(in.InvoiceCategory).
			SetNillablePurchasePurpose(in.PurchasePurpose).
			SetNillableSupplierPurchaseOrderNo(in.SupplierPurchaseOrderNo).
			SetSupplierSnapshot(in.SupplierSnapshot).
			SetContractPartySnapshot(in.ContractPartySnapshot).
			SetPurchaseDate(in.PurchaseDate).
			SetNillableExpectedArrivalDate(in.ExpectedArrivalDate).
			SetNillableSupplierConfirmedArrivalDate(in.SupplierConfirmedArrivalDate).
			SetNillableDeliveryAddress(in.DeliveryAddress).
			SetLifecycleStatus(biz.PurchaseOrderStatusDraft).
			SetNillableNote(in.Note).
			Save(ctx)
		if err != nil {
			return nil, err
		}
	}

	existingItems, err := tx.PurchaseOrderItem.Query().
		Where(purchaseorderitem.PurchaseOrderID(orderRow.ID)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	existingByID := make(map[int]*ent.PurchaseOrderItem, len(existingItems))
	existingOpenItems := make([]*ent.PurchaseOrderItem, 0, len(existingItems))
	maxLineNo := 0
	for _, existing := range existingItems {
		existingByID[existing.ID] = existing
		if existing.LineNo > maxLineNo {
			maxLineNo = existing.LineNo
		}
		if existing.LineStatus == biz.PurchaseOrderItemStatusOpen {
			existingOpenItems = append(existingOpenItems, existing)
		}
	}
	submittedIDs := map[int]struct{}{}
	for index, item := range items {
		mutation := item.PurchaseOrderItemMutation
		mutation.PurchaseOrderID = orderRow.ID
		displayOrder := index + 1
		if item.ID > 0 {
			current, ok := existingByID[item.ID]
			if !ok {
				return nil, biz.ErrPurchaseOrderItemNotFound
			}
			if current.LineStatus == biz.PurchaseOrderItemStatusCanceled || current.LineStatus == biz.PurchaseOrderItemStatusClosed {
				return nil, biz.ErrSourceOrderStateInvalid
			}
			if err := preparePurchaseItemPrintSnapshots(ctx, tx.Client(), &mutation, current); err != nil {
				return nil, err
			}
			mutation.LineNo = current.LineNo
			if _, err := savePurchaseOrderItemUpdate(ctx, tx, item.ID, displayOrder, &mutation); err != nil {
				return nil, err
			}
			submittedIDs[item.ID] = struct{}{}
			continue
		}
		if err := preparePurchaseItemPrintSnapshots(ctx, tx.Client(), &mutation, nil); err != nil {
			return nil, err
		}
		maxLineNo++
		mutation.LineNo = maxLineNo
		if _, err := tx.PurchaseOrderItem.Create().
			SetPurchaseOrderID(mutation.PurchaseOrderID).
			SetLineNo(mutation.LineNo).
			SetDisplayOrder(displayOrder).
			SetMaterialID(mutation.MaterialID).
			SetUnitID(mutation.UnitID).
			SetNillableMaterialSpecSnapshot(mutation.MaterialSpecSnapshot).
			SetNillableSupplierItemNoSnapshot(mutation.SupplierItemNoSnapshot).
			SetNillableUnitNameSnapshot(mutation.UnitNameSnapshot).
			SetNillableMaterialCodeSnapshot(mutation.MaterialCodeSnapshot).
			SetNillableMaterialNameSnapshot(mutation.MaterialNameSnapshot).
			SetNillableColorSnapshot(mutation.ColorSnapshot).
			SetNillableProductOrderNoSnapshot(mutation.ProductOrderNoSnapshot).
			SetNillableProductNoSnapshot(mutation.ProductNoSnapshot).
			SetNillableProductNameSnapshot(mutation.ProductNameSnapshot).
			SetPurchasedQuantity(mutation.PurchasedQuantity).
			SetNillableUnitPrice(mutation.UnitPrice).
			SetNillableAmount(mutation.Amount).
			SetNillableExpectedArrivalDate(mutation.ExpectedArrivalDate).
			SetLineStatus(biz.PurchaseOrderItemStatusOpen).
			SetNillableNote(mutation.Note).
			Save(ctx); err != nil {
			return nil, err
		}
	}

	for _, existing := range existingOpenItems {
		if _, ok := submittedIDs[existing.ID]; ok {
			continue
		}
		if _, err := tx.PurchaseOrderItem.UpdateOneID(existing.ID).
			SetLineStatus(biz.PurchaseOrderItemStatusCanceled).
			Save(ctx); err != nil {
			return nil, err
		}
	}

	itemRows, err := tx.PurchaseOrderItem.Query().
		Where(purchaseorderitem.PurchaseOrderID(orderRow.ID)).
		Order(sourceDocumentItemOrder(
			purchaseorderitem.FieldDisplayOrder,
			purchaseorderitem.FieldLineNo,
			purchaseorderitem.FieldID,
		)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return &biz.PurchaseOrderWithItems{
		Order: entPurchaseOrderToBiz(orderRow),
		Items: entPurchaseOrderItemsToBiz(itemRows),
	}, nil
}

func purchaseOrderLifecyclePredecessors(next string) []string {
	statuses := []string{
		biz.PurchaseOrderStatusDraft,
		biz.PurchaseOrderStatusSubmitted,
		biz.PurchaseOrderStatusApproved,
		biz.PurchaseOrderStatusClosed,
		biz.PurchaseOrderStatusCanceled,
	}
	allowed := make([]string, 0, len(statuses))
	for _, current := range statuses {
		if biz.IsPurchaseOrderLifecycleTransitionAllowed(current, next) {
			allowed = append(allowed, current)
		}
	}
	return allowed
}

func (r *purchaseOrderRepo) SupplierIsActive(ctx context.Context, id int) (bool, error) {
	return r.data.supplierIsActive(ctx, id)
}

func (r *purchaseOrderRepo) SupplierDefaultPaymentTermDays(ctx context.Context, id int) (int, error) {
	row, err := r.data.postgres.Supplier.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return 0, biz.ErrSupplierNotFound
		}
		return 0, err
	}
	return row.DefaultPaymentTermDays, nil
}

func (r *purchaseOrderRepo) SupplierPurchaseDefaults(ctx context.Context, id int) (*biz.SupplierPurchaseDefaults, error) {
	row, err := r.data.postgres.Supplier.Get(ctx, id)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrSupplierNotFound
		}
		return nil, err
	}
	return &biz.SupplierPurchaseDefaults{
		PaymentMethod:   row.DefaultPaymentMethod,
		InvoiceRequired: row.DefaultInvoiceRequired,
		InvoiceCategory: row.DefaultInvoiceCategory,
	}, nil
}

func (r *purchaseOrderRepo) MaterialIsActive(ctx context.Context, id int) (bool, error) {
	return r.data.materialIsActive(ctx, id)
}

func (r *purchaseOrderRepo) UnitIsActive(ctx context.Context, id int) (bool, error) {
	return r.data.unitIsActive(ctx, id)
}

func savePurchaseOrderItemUpdate(ctx context.Context, tx *ent.Tx, id int, displayOrder int, in *biz.PurchaseOrderItemMutation) (*ent.PurchaseOrderItem, error) {
	update := tx.PurchaseOrderItem.UpdateOneID(id).
		SetPurchaseOrderID(in.PurchaseOrderID).
		SetLineNo(in.LineNo).
		SetDisplayOrder(displayOrder).
		SetMaterialID(in.MaterialID).
		SetUnitID(in.UnitID).
		SetPurchasedQuantity(in.PurchasedQuantity)
	if in.MaterialSpecSnapshot == nil {
		update.ClearMaterialSpecSnapshot()
	} else {
		update.SetMaterialSpecSnapshot(*in.MaterialSpecSnapshot)
	}
	if in.SupplierItemNoSnapshot == nil {
		update.ClearSupplierItemNoSnapshot()
	} else {
		update.SetSupplierItemNoSnapshot(*in.SupplierItemNoSnapshot)
	}
	if in.UnitNameSnapshot == nil {
		update.ClearUnitNameSnapshot()
	} else {
		update.SetUnitNameSnapshot(*in.UnitNameSnapshot)
	}
	if in.MaterialCodeSnapshot == nil {
		update.ClearMaterialCodeSnapshot()
	} else {
		update.SetMaterialCodeSnapshot(*in.MaterialCodeSnapshot)
	}
	if in.MaterialNameSnapshot == nil {
		update.ClearMaterialNameSnapshot()
	} else {
		update.SetMaterialNameSnapshot(*in.MaterialNameSnapshot)
	}
	if in.ColorSnapshot == nil {
		update.ClearColorSnapshot()
	} else {
		update.SetColorSnapshot(*in.ColorSnapshot)
	}
	if in.ProductOrderNoSnapshot == nil {
		update.ClearProductOrderNoSnapshot()
	} else {
		update.SetProductOrderNoSnapshot(*in.ProductOrderNoSnapshot)
	}
	if in.ProductNoSnapshot == nil {
		update.ClearProductNoSnapshot()
	} else {
		update.SetProductNoSnapshot(*in.ProductNoSnapshot)
	}
	if in.ProductNameSnapshot == nil {
		update.ClearProductNameSnapshot()
	} else {
		update.SetProductNameSnapshot(*in.ProductNameSnapshot)
	}
	if in.UnitPrice == nil {
		update.ClearUnitPrice()
	} else {
		update.SetUnitPrice(*in.UnitPrice)
	}
	if in.Amount == nil {
		update.ClearAmount()
	} else {
		update.SetAmount(*in.Amount)
	}
	if in.ExpectedArrivalDate == nil {
		update.ClearExpectedArrivalDate()
	} else {
		update.SetExpectedArrivalDate(*in.ExpectedArrivalDate)
	}
	if in.Note == nil {
		update.ClearNote()
	} else {
		update.SetNote(*in.Note)
	}
	row, err := update.Save(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrPurchaseOrderItemNotFound
		}
		return nil, err
	}
	return row, nil
}

func entPurchaseOrderToBiz(row *ent.PurchaseOrder) *biz.PurchaseOrder {
	if row == nil {
		return nil
	}
	return &biz.PurchaseOrder{
		ID:                           row.ID,
		PurchaseOrderNo:              row.PurchaseOrderNo,
		SupplierID:                   row.SupplierID,
		Currency:                     row.Currency,
		PaymentTermDays:              row.PaymentTermDays,
		PaymentMethod:                row.PaymentMethod,
		InvoiceRequired:              row.InvoiceRequired,
		InvoiceCategory:              row.InvoiceCategory,
		PurchasePurpose:              row.PurchasePurpose,
		SupplierPurchaseOrderNo:      row.SupplierPurchaseOrderNo,
		SupplierSnapshot:             row.SupplierSnapshot,
		ContractPartySnapshot:        row.ContractPartySnapshot,
		PurchaseDate:                 row.PurchaseDate,
		ExpectedArrivalDate:          row.ExpectedArrivalDate,
		SupplierConfirmedArrivalDate: row.SupplierConfirmedArrivalDate,
		DeliveryAddress:              row.DeliveryAddress,
		LifecycleStatus:              row.LifecycleStatus,
		Version:                      row.Version,
		SettlementAction:             row.SettlementAction,
		SettlementMode:               row.SettlementMode,
		SettlementReason:             row.SettlementReason,
		SettledAt:                    row.SettledAt,
		SettledBy:                    row.SettledBy,
		Note:                         row.Note,
		CreatedAt:                    row.CreatedAt,
		UpdatedAt:                    row.UpdatedAt,
	}
}

func entPurchaseOrdersToBiz(rows []*ent.PurchaseOrder) []*biz.PurchaseOrder {
	out := make([]*biz.PurchaseOrder, 0, len(rows))
	for _, row := range rows {
		out = append(out, entPurchaseOrderToBiz(row))
	}
	return out
}

func entPurchaseOrderItemToBiz(row *ent.PurchaseOrderItem) *biz.PurchaseOrderItem {
	if row == nil {
		return nil
	}
	return &biz.PurchaseOrderItem{
		ID:                     row.ID,
		PurchaseOrderID:        row.PurchaseOrderID,
		LineNo:                 row.LineNo,
		MaterialID:             row.MaterialID,
		UnitID:                 row.UnitID,
		MaterialSpecSnapshot:   row.MaterialSpecSnapshot,
		SupplierItemNoSnapshot: row.SupplierItemNoSnapshot,
		UnitNameSnapshot:       row.UnitNameSnapshot,
		MaterialCodeSnapshot:   row.MaterialCodeSnapshot,
		MaterialNameSnapshot:   row.MaterialNameSnapshot,
		ColorSnapshot:          row.ColorSnapshot,
		ProductOrderNoSnapshot: row.ProductOrderNoSnapshot,
		ProductNoSnapshot:      row.ProductNoSnapshot,
		ProductNameSnapshot:    row.ProductNameSnapshot,
		PurchasedQuantity:      row.PurchasedQuantity,
		UnitPrice:              row.UnitPrice,
		Amount:                 row.Amount,
		ExpectedArrivalDate:    row.ExpectedArrivalDate,
		LineStatus:             row.LineStatus,
		Note:                   row.Note,
		CreatedAt:              row.CreatedAt,
		UpdatedAt:              row.UpdatedAt,
	}
}

func entPurchaseOrderItemsToBiz(rows []*ent.PurchaseOrderItem) []*biz.PurchaseOrderItem {
	out := make([]*biz.PurchaseOrderItem, 0, len(rows))
	for _, row := range rows {
		out = append(out, entPurchaseOrderItemToBiz(row))
	}
	return out
}

// Source identity changes take a fresh snapshot; ordinary edits preserve the saved
// contract values, including unknown values on orders created before these fields.
func preparePurchaseItemPrintSnapshots(ctx context.Context, client *ent.Client, in *biz.PurchaseOrderItemMutation, current *ent.PurchaseOrderItem) error {
	order, err := client.PurchaseOrder.Get(ctx, in.PurchaseOrderID)
	if err != nil {
		return err
	}
	if err := validatePurchaseMaterialSupplier(ctx, client, order.SupplierID, []int{in.MaterialID}); err != nil {
		return err
	}
	if current != nil && current.MaterialID == in.MaterialID {
		in.MaterialSpecSnapshot = current.MaterialSpecSnapshot
		in.SupplierItemNoSnapshot = current.SupplierItemNoSnapshot
	} else {
		material, err := client.Material.Get(ctx, in.MaterialID)
		if err != nil {
			return err
		}
		in.MaterialSpecSnapshot = material.Spec
		in.SupplierItemNoSnapshot = material.SupplierItemNo
	}
	if current != nil && current.UnitID == in.UnitID {
		in.UnitNameSnapshot = current.UnitNameSnapshot
	} else {
		unit, err := client.Unit.Get(ctx, in.UnitID)
		if err != nil {
			return err
		}
		in.UnitNameSnapshot = &unit.Name
	}
	return nil
}
