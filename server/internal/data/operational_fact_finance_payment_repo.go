package data

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/customer"
	"server/internal/data/model/ent/financeallocation"
	"server/internal/data/model/ent/financecreditnote"
	"server/internal/data/model/ent/financefact"
	"server/internal/data/model/ent/financepayment"
	"server/internal/data/model/ent/processinstance"
	"server/internal/data/model/ent/supplier"

	"github.com/shopspring/decimal"
)

var _ biz.FinancePaymentRepo = (*operationalFactRepo)(nil)

func (r *operationalFactRepo) CreateFinancePayment(ctx context.Context, in *biz.FinancePaymentCreate, actorID int, payloadHash string) (*biz.FinancePayment, error) {
	if replay, found, err := r.findFinancePaymentReplay(ctx, actorID, in.IdempotencyKey, payloadHash); err != nil || found {
		return replay, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if in.Kind != biz.FinancePaymentKindRefund {
		if err := lockAndValidateFinancePaymentCounterparty(ctx, tx, in.CounterpartyType, in.CounterpartyID); err != nil {
			return nil, err
		}
	}
	if replay, found, replayErr := r.findFinancePaymentReplayWithClient(ctx, tx.client, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
		if replayErr != nil {
			return nil, replayErr
		}
		if err := tx.sqlTx.Commit(); err != nil {
			return nil, err
		}
		tx = nil
		return replay, nil
	}
	if err := validateFinanceCashSource(ctx, tx, in.Kind, in.SourceType, in.SourceID, in.RefundOfPaymentID, in.CounterpartyID, in.CounterpartyType, in.Currency, in.Direction, in.Amount); err != nil {
		return nil, err
	}
	create := tx.client.FinancePayment.Create().SetPaymentNo(in.PaymentNo).SetDirection(in.Direction).SetCounterpartyType(in.CounterpartyType).SetCounterpartyID(in.CounterpartyID).SetAmount(in.Amount).SetCurrency(in.Currency).SetAccountRef(in.AccountRef).SetEvidenceRef(in.EvidenceRef).SetIdempotencyKey(in.IdempotencyKey).SetIdempotencyPayloadHash(payloadHash).SetCreatedBy(actorID)
	create.SetKind(in.Kind)
	if in.SourceType != "" {
		create.SetSourceType(in.SourceType).SetSourceID(in.SourceID)
	}
	if in.RefundOfPaymentID > 0 {
		create.SetRefundOfPaymentID(in.RefundOfPaymentID)
	}
	if in.PurposeNote != "" {
		create.SetPurposeNote(in.PurposeNote)
	}
	if in.OccurredAtSpecified {
		create.SetOccurredAt(in.OccurredAt)
	}
	row, err := create.Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			if rollbackErr := tx.sqlTx.Rollback(); rollbackErr != nil {
				return nil, rollbackErr
			}
			tx = nil
			if replay, found, replayErr := r.findFinancePaymentReplay(ctx, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
				return replay, replayErr
			}
		}
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return entFinancePaymentToBiz(row, nil), nil
}

func lockAndValidateFinancePaymentCounterparty(ctx context.Context, tx *inventoryDBTx, counterpartyType string, counterpartyID int) error {
	switch counterpartyType {
	case biz.FinanceCounterpartyCustomer:
		if err := lockOperationalFactRow(ctx, tx, "customers", counterpartyID, biz.ErrCustomerNotFound); err != nil {
			return err
		}
		row, err := tx.client.Customer.Query().Where(customer.ID(counterpartyID)).Only(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return biz.ErrCustomerNotFound
			}
			return err
		}
		if !row.IsActive {
			return biz.ErrCustomerInactive
		}
	case biz.FinanceCounterpartySupplier:
		if err := lockOperationalFactRow(ctx, tx, "suppliers", counterpartyID, biz.ErrSupplierNotFound); err != nil {
			return err
		}
		row, err := tx.client.Supplier.Query().Where(supplier.ID(counterpartyID)).Only(ctx)
		if err != nil {
			if ent.IsNotFound(err) {
				return biz.ErrSupplierNotFound
			}
			return err
		}
		if !row.IsActive {
			return biz.ErrSupplierInactive
		}
	default:
		return biz.ErrBadParam
	}
	return nil
}

func (r *operationalFactRepo) CancelFinancePayment(ctx context.Context, in *biz.FinancePaymentTransition, actorID int) (*biz.FinancePayment, error) {
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if err := lockOperationalFactRow(ctx, tx, "finance_payments", in.ID, biz.ErrBadParam); err != nil {
		return nil, err
	}
	payment, err := tx.client.FinancePayment.Get(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if payment.Version != in.ExpectedVersion {
		if payment.Status == biz.FinancePaymentStatusCancelled &&
			payment.Version == in.ExpectedVersion+1 &&
			payment.CancelledBy != nil && *payment.CancelledBy == actorID &&
			payment.CancelReason != nil && *payment.CancelReason == in.Reason {
			return financePaymentWithAllocations(ctx, tx.client, payment)
		}
		return nil, biz.ErrIdempotencyConflict
	}
	switch payment.Status {
	case biz.FinancePaymentStatusDraft:
		hasProcess, err := tx.client.ProcessInstance.Query().Where(
			processinstance.ProcessKey(biz.ProcessKeyFinancePaymentApproval),
			processinstance.BusinessRefType("finance_payment"),
			processinstance.BusinessRefID(payment.ID),
		).Exist(ctx)
		if err != nil {
			return nil, err
		}
		if hasProcess {
			return nil, biz.ErrProcessSourceLifecycleDependency
		}
	case biz.FinancePaymentStatusApproved:
		blocked, err := tx.client.ProcessInstance.Query().Where(
			processinstance.ProcessKey(biz.ProcessKeyFinancePaymentApproval),
			processinstance.BusinessRefType("finance_payment"),
			processinstance.BusinessRefID(payment.ID),
			processinstance.Status(biz.ProcessStatusBlocked),
		).Exist(ctx)
		if err != nil {
			return nil, err
		}
		if !blocked {
			return nil, biz.ErrProcessSourceLifecycleDependency
		}
	default:
		return nil, biz.ErrBadParam
	}
	now := time.Now().UTC()
	affected, err := tx.client.FinancePayment.Update().
		Where(
			financepayment.ID(payment.ID),
			financepayment.Version(payment.Version),
			financepayment.Status(payment.Status),
		).
		SetStatus(biz.FinancePaymentStatusCancelled).
		SetCancelledAt(now).
		SetCancelledBy(actorID).
		SetCancelReason(in.Reason).
		SetVersion(payment.Version + 1).
		Save(ctx)
	if err != nil {
		return nil, err
	}
	if affected != 1 {
		return nil, biz.ErrIdempotencyConflict
	}
	if err := recordDocumentTransition(ctx, tx.client, "finance_payment", payment.ID, "cancel", payment.Status, biz.FinancePaymentStatusCancelled, actorID, in.Reason); err != nil {
		return nil, err
	}
	updated, err := tx.client.FinancePayment.Get(ctx, payment.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrBadParam
		}
		return nil, err
	}
	if payment.Status == biz.FinancePaymentStatusApproved {
		if err := markProcessDomainCommandEffectCompensatedWithClient(
			ctx,
			tx.client,
			biz.ProcessDomainCommandFinancePaymentApprove,
			"finance_payment",
			payment.ID,
			in.Reason,
			actorID,
		); err != nil {
			return nil, err
		}
	}
	out, err := financePaymentWithAllocations(ctx, tx.client, updated)
	if err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

func (r *operationalFactRepo) ApproveFinancePaymentForProcessCommand(
	ctx context.Context,
	id int,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
	reason string,
) (*biz.FinancePayment, error) {
	return r.decideFinancePaymentForProcessCommand(ctx, id, command, result, actorID, reason, biz.FinancePaymentStatusApproved)
}

func (r *operationalFactRepo) RejectFinancePaymentForProcessCommand(
	ctx context.Context,
	id int,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
	reason string,
) (*biz.FinancePayment, error) {
	return r.decideFinancePaymentForProcessCommand(ctx, id, command, result, actorID, reason, biz.FinancePaymentStatusRejected)
}

func (r *operationalFactRepo) decideFinancePaymentForProcessCommand(
	ctx context.Context,
	id int,
	command *biz.ProcessDomainCommandInput,
	commandResult *biz.ProcessDomainCommandResult,
	actorID int,
	reason string,
	target string,
) (*biz.FinancePayment, error) {
	if command == nil || commandResult == nil || id <= 0 || actorID <= 0 {
		return nil, biz.ErrBadParam
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if err := lockOperationalFactRow(ctx, tx, "finance_payments", id, biz.ErrBadParam); err != nil {
		return nil, err
	}
	payment, err := tx.client.FinancePayment.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if payment.Status != biz.FinancePaymentStatusDraft || payment.CreatedBy == actorID {
		return nil, biz.ErrBadParam
	}
	now := time.Now().UTC()
	update := tx.client.FinancePayment.Update().
		Where(
			financepayment.ID(payment.ID),
			financepayment.Version(payment.Version),
			financepayment.Status(biz.FinancePaymentStatusDraft),
		).
		SetStatus(target).
		SetVersion(payment.Version + 1)
	switch target {
	case biz.FinancePaymentStatusApproved:
		update.SetApprovedAt(now).SetApprovedBy(actorID)
	case biz.FinancePaymentStatusRejected:
		if reason == "" {
			return nil, biz.ErrBadParam
		}
		update.SetRejectedAt(now).SetRejectedBy(actorID).SetRejectReason(reason)
	default:
		return nil, biz.ErrBadParam
	}
	affected, err := update.Save(ctx)
	if err != nil {
		return nil, err
	}
	if affected != 1 {
		return nil, biz.ErrIdempotencyConflict
	}
	action := "approve"
	if target == biz.FinancePaymentStatusRejected {
		action = "reject"
	}
	if err := recordDocumentTransition(ctx, tx.client, "finance_payment", payment.ID, action, payment.Status, target, actorID, reason); err != nil {
		return nil, err
	}
	updated, err := tx.client.FinancePayment.Get(ctx, payment.ID)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrBadParam
		}
		return nil, err
	}
	if err := recordProcessDomainCommandResultInInventoryTx(ctx, tx, command, commandResult, actorID); err != nil {
		return nil, err
	}
	out, err := financePaymentWithAllocations(ctx, tx.client, updated)
	if err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return out, nil
}

func (r *operationalFactRepo) PostFinancePaymentForProcessCommand(
	ctx context.Context,
	in *biz.FinancePaymentPost,
	command *biz.ProcessDomainCommandInput,
	result *biz.ProcessDomainCommandResult,
	actorID int,
) (*biz.FinancePayment, error) {
	return r.postFinancePayment(ctx, in, actorID, command, result)
}

func (r *operationalFactRepo) postFinancePayment(
	ctx context.Context,
	in *biz.FinancePaymentPost,
	actorID int,
	command *biz.ProcessDomainCommandInput,
	commandResult *biz.ProcessDomainCommandResult,
) (*biz.FinancePayment, error) {
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	payment, err := lockFinancePaymentBalance(ctx, tx, in.ID)
	if err != nil {
		return nil, err
	}
	if command != nil {
		in.ExpectedVersion = payment.Version
	}
	if payment.Version != in.ExpectedVersion {
		if payment.Status == biz.FinancePaymentStatusPosted && payment.Version == in.ExpectedVersion+1 &&
			payment.PostedBy != nil && *payment.PostedBy == actorID {
			replay, replayErr := financePaymentWithAllocations(ctx, tx.client, payment)
			if replayErr != nil {
				return nil, replayErr
			}
			if financePaymentPostIntentMatches(replay, in.Allocations) {
				return replay, nil
			}
		}
		return nil, biz.ErrIdempotencyConflict
	}
	if payment.Status != biz.FinancePaymentStatusApproved {
		return nil, biz.ErrBadParam
	}
	allocations := append([]biz.FinancePaymentAllocationInput(nil), in.Allocations...)
	sort.Slice(allocations, func(i, j int) bool { return allocations[i].FinanceFactID < allocations[j].FinanceFactID })
	total := decimal.Zero
	for _, a := range allocations {
		total = total.Add(a.Amount)
	}
	if payment.Kind == biz.FinancePaymentKindAdvance || payment.Kind == biz.FinancePaymentKindRefund {
		if len(allocations) != 0 {
			return nil, biz.ErrBadParam
		}
		if err := validateFinancePaymentCashSource(ctx, tx, payment); err != nil {
			return nil, err
		}
	} else if !total.Equal(payment.Amount) {
		return nil, biz.ErrBadParam
	}
	postedIDs := make([]int, 0, len(allocations))
	for _, a := range allocations {
		if err := lockOperationalFactRow(ctx, tx, "finance_facts", a.FinanceFactID, biz.ErrBadParam); err != nil {
			return nil, err
		}
		fact, err := tx.client.FinanceFact.Get(ctx, a.FinanceFactID)
		if err != nil {
			return nil, err
		}
		if err := validateFinancePaymentTarget(payment, fact); err != nil {
			return nil, err
		}
		outstanding, err := financeFactOutstanding(ctx, tx.client, fact.ID, fact.Amount)
		if err != nil {
			return nil, err
		}
		if a.Amount.GreaterThan(outstanding) {
			return nil, biz.ErrBadParam
		}
		key := fmt.Sprintf("FINANCE_PAYMENT:%d:%d:POST", payment.ID, fact.ID)
		allocation, err := tx.client.FinanceAllocation.Create().SetPaymentID(payment.ID).SetFinanceFactID(fact.ID).SetAmount(a.Amount).SetCurrency(payment.Currency).SetStatus(biz.FinanceAllocationStatusPosted).SetIdempotencyKey(key).SetCreatedBy(actorID).Save(ctx)
		if err != nil {
			return nil, err
		}
		postedIDs = append(postedIDs, allocation.ID)
		if a.Amount.Equal(outstanding) {
			if err := setFinanceFactSettlement(ctx, tx, fact.ID, true, actorID); err != nil {
				return nil, err
			}
		}
	}
	now := time.Now()
	if err := updateFinancePaymentStatus(ctx, tx, payment.ID, payment.Version, biz.FinancePaymentStatusPosted, now, actorID, ""); err != nil {
		return nil, err
	}
	if payment.RefundOfPaymentID != nil {
		if _, err := tx.client.FinancePayment.Update().Where(financepayment.ID(*payment.RefundOfPaymentID)).AddVersion(1).Save(ctx); err != nil {
			return nil, err
		}
	}
	if err := recordDocumentTransition(ctx, tx.client, "finance_payment", payment.ID, "post", payment.Status, biz.FinancePaymentStatusPosted, actorID, "", postedIDs...); err != nil {
		return nil, err
	}
	updated, err := tx.client.FinancePayment.Get(ctx, payment.ID)
	if err != nil {
		return nil, err
	}
	out, err := financePaymentWithAllocations(ctx, tx.client, updated)
	if err != nil {
		return nil, err
	}
	if command != nil {
		if err := recordProcessDomainCommandResultInInventoryTx(ctx, tx, command, commandResult, actorID); err != nil {
			return nil, err
		}
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return out, nil
}

func (r *operationalFactRepo) ReverseFinancePayment(ctx context.Context, in *biz.FinancePaymentReverse, actorID int) (*biz.FinancePayment, error) {
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	payment, err := lockFinancePaymentBalance(ctx, tx, in.ID)
	if err != nil {
		return nil, err
	}
	if payment.Version != in.ExpectedVersion {
		if payment.Status == biz.FinancePaymentStatusReversed && payment.Version == in.ExpectedVersion+1 &&
			payment.ReversedBy != nil && *payment.ReversedBy == actorID && payment.ReverseReason != nil &&
			*payment.ReverseReason == in.Reason {
			return financePaymentWithAllocations(ctx, tx.client, payment)
		}
		return nil, biz.ErrIdempotencyConflict
	}
	if payment.Status != biz.FinancePaymentStatusPosted {
		return nil, biz.ErrBadParam
	}
	activeRefund, err := tx.client.FinancePayment.Query().Where(financepayment.RefundOfPaymentID(payment.ID), financepayment.StatusIn(biz.FinancePaymentStatusDraft, biz.FinancePaymentStatusApproved, biz.FinancePaymentStatusPosted)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if activeRefund {
		return nil, biz.ErrBadParam
	}
	rows, err := tx.client.FinanceAllocation.Query().Where(financeallocation.PaymentID(payment.ID), financeallocation.Status(biz.FinanceAllocationStatusPosted)).Order(ent.Asc(financeallocation.FieldFinanceFactID)).All(ctx)
	if err != nil {
		return nil, err
	}
	reversedIDs := make([]int, 0, len(rows))
	for _, a := range rows {
		alreadyReversed, err := tx.client.FinanceAllocation.Query().Where(financeallocation.ReversalOfAllocationID(a.ID)).Exist(ctx)
		if err != nil {
			return nil, err
		}
		if alreadyReversed {
			continue
		}
		reversedIDs = append(reversedIDs, a.ID)
		if err := reversePaymentAllocation(ctx, tx, a, actorID, in.Reason); err != nil {
			return nil, err
		}
	}
	if payment.RefundOfPaymentID != nil {
		if _, err := tx.client.FinancePayment.Update().Where(financepayment.ID(*payment.RefundOfPaymentID)).AddVersion(1).Save(ctx); err != nil {
			return nil, err
		}
	}

	now := time.Now()
	if err := updateFinancePaymentStatus(ctx, tx, payment.ID, payment.Version, biz.FinancePaymentStatusReversed, now, actorID, in.Reason); err != nil {
		return nil, err
	}
	if err := recordDocumentTransition(ctx, tx.client, "finance_payment", payment.ID, "reverse", payment.Status, biz.FinancePaymentStatusReversed, actorID, in.Reason, reversedIDs...); err != nil {
		return nil, err
	}
	if err := markProcessDomainCommandEffectsCompensatedWithClient(
		ctx,
		tx.client,
		[]string{
			biz.ProcessDomainCommandFinancePaymentApprove,
			biz.ProcessDomainCommandFinancePaymentPost,
		},
		"finance_payment",
		payment.ID,
		in.Reason,
		actorID,
	); err != nil {
		return nil, err
	}
	updated, err := tx.client.FinancePayment.Get(ctx, payment.ID)
	if err != nil {
		return nil, err
	}
	out, err := financePaymentWithAllocations(ctx, tx.client, updated)
	if err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return out, nil
}

func financePaymentPostIntentMatches(payment *biz.FinancePayment, expected []biz.FinancePaymentAllocationInput) bool {
	if payment == nil {
		return false
	}
	actual := make([]biz.FinancePaymentAllocationInput, 0, len(payment.Allocations))
	for _, allocation := range payment.Allocations {
		if allocation != nil && allocation.Status == biz.FinanceAllocationStatusPosted && allocation.ReversalOfAllocationID == nil {
			actual = append(actual, biz.FinancePaymentAllocationInput{FinanceFactID: allocation.FinanceFactID, Amount: allocation.Amount})
		}
	}
	sort.Slice(actual, func(i, j int) bool { return actual[i].FinanceFactID < actual[j].FinanceFactID })
	expected = append([]biz.FinancePaymentAllocationInput(nil), expected...)
	sort.Slice(expected, func(i, j int) bool { return expected[i].FinanceFactID < expected[j].FinanceFactID })
	if len(actual) != len(expected) {
		return false
	}
	for index := range actual {
		if actual[index].FinanceFactID != expected[index].FinanceFactID || !actual[index].Amount.Equal(expected[index].Amount) {
			return false
		}
	}
	return true
}

func (r *operationalFactRepo) CreateFinanceCreditNote(ctx context.Context, in *biz.FinanceCreditNoteCreate, actorID int, payloadHash string) (*biz.FinanceCreditNote, error) {
	if replay, found, err := r.findFinanceCreditReplay(ctx, actorID, in.IdempotencyKey, payloadHash); err != nil || found {
		return replay, err
	}
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	if err := lockOperationalFactRow(ctx, tx, "finance_facts", in.FinanceFactID, biz.ErrBadParam); err != nil {
		return nil, err
	}
	if replay, found, replayErr := r.findFinanceCreditReplayWithClient(ctx, tx.client, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
		if replayErr != nil {
			return nil, replayErr
		}
		if err := tx.sqlTx.Commit(); err != nil {
			return nil, err
		}
		tx = nil
		return replay, nil
	}
	fact, err := tx.client.FinanceFact.Get(ctx, in.FinanceFactID)
	if err != nil {
		return nil, err
	}
	if fact.Status != biz.OperationalFactStatusPosted {
		return nil, biz.ErrBadParam
	}
	if fact.FactType != biz.FinanceFactReceivable && fact.FactType != biz.FinanceFactPayable {
		return nil, biz.ErrBadParam
	}
	outstandingAmounts, err := financeFactOutstandingAmounts(ctx, tx.client, []*ent.FinanceFact{fact})
	if err != nil {
		return nil, err
	}
	outstanding := outstandingAmounts[fact.ID]
	if in.Amount.GreaterThan(outstanding) {
		return nil, biz.ErrBadParam
	}
	settledAfterCredit := in.Amount.Equal(outstanding)
	row, err := tx.client.FinanceCreditNote.Create().SetCreditNoteNo(in.CreditNoteNo).SetFinanceFactID(fact.ID).SetAmount(in.Amount).SetCurrency(fact.Currency).SetStatus(biz.FinanceAllocationStatusPosted).SetReason(in.Reason).SetIdempotencyKey(in.IdempotencyKey).SetIdempotencyPayloadHash(payloadHash).SetCreatedBy(actorID).Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			if rollbackErr := tx.sqlTx.Rollback(); rollbackErr != nil {
				return nil, rollbackErr
			}
			tx = nil
			if replay, found, replayErr := r.findFinanceCreditReplay(ctx, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
				return replay, replayErr
			}
		}
		return nil, err
	}
	if err := setFinanceFactSettlement(ctx, tx, fact.ID, settledAfterCredit, actorID); err != nil {
		return nil, err
	}
	out, err := financeCreditNoteWithFact(ctx, tx.client, row)
	if err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return out, nil
}

func (r *operationalFactRepo) ReverseFinanceCreditNote(ctx context.Context, in *biz.FinanceCreditNoteReverse, actorID int, payloadHash string) (*biz.FinanceCreditNote, error) {
	tx, err := r.inv.beginInventoryDBTx(ctx)
	if err != nil {
		return nil, err
	}
	defer rollbackInventoryDBTx(ctx, tx, r.log)
	factID, err := lockCreditNoteFinanceFact(ctx, tx, in.CreditNoteID)
	if err != nil {
		return nil, err
	}
	source, err := tx.client.FinanceCreditNote.Get(ctx, in.CreditNoteID)
	if err != nil {
		return nil, err
	}
	if source.FinanceFactID != factID || source.Status != biz.FinanceAllocationStatusPosted || source.ReversalOfCreditNoteID != nil {
		return nil, biz.ErrBadParam
	}
	if replay, found, replayErr := r.findFinanceCreditReplayWithClient(ctx, tx.client, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
		if replayErr != nil {
			return nil, replayErr
		}
		if err := tx.sqlTx.Commit(); err != nil {
			return nil, err
		}
		tx = nil
		return replay, nil
	}
	alreadyReversed, err := tx.client.FinanceCreditNote.Query().Where(financecreditnote.ReversalOfCreditNoteID(source.ID)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if alreadyReversed {
		return nil, biz.ErrIdempotencyConflict
	}
	fact, err := tx.client.FinanceFact.Get(ctx, factID)
	if err != nil {
		return nil, err
	}
	if source.BalanceDirection == biz.FinanceAdjustmentIncrease {
		available, err := financeFactOutstanding(ctx, tx.client, fact.ID, fact.Amount)
		if err != nil {
			return nil, err
		}
		if source.Amount.GreaterThan(available) {
			return nil, biz.ErrFinanceAllocationDependency
		}
	}
	row, err := tx.client.FinanceCreditNote.Create().SetCreditNoteNo(in.CreditNoteNo).SetFinanceFactID(source.FinanceFactID).SetReversalOfCreditNoteID(source.ID).SetBalanceDirection(source.BalanceDirection).SetNillableSourceType(source.SourceType).SetNillableSourceID(source.SourceID).SetAmount(source.Amount).SetCurrency(source.Currency).SetStatus(biz.FinanceAllocationStatusReversed).SetReason(in.Reason).SetIdempotencyKey(in.IdempotencyKey).SetIdempotencyPayloadHash(payloadHash).SetCreatedBy(actorID).Save(ctx)
	if err != nil {
		if ent.IsConstraintError(err) {
			if rollbackErr := tx.sqlTx.Rollback(); rollbackErr != nil {
				return nil, rollbackErr
			}
			tx = nil
			if replay, found, replayErr := r.findFinanceCreditReplay(ctx, actorID, in.IdempotencyKey, payloadHash); replayErr != nil || found {
				return replay, replayErr
			}
		}
		return nil, err
	}
	outstanding, err := financeFactOutstanding(ctx, tx.client, source.FinanceFactID, fact.Amount)
	if err != nil {
		return nil, err
	}
	if err := setFinanceFactSettlement(ctx, tx, source.FinanceFactID, outstanding.IsZero(), actorID); err != nil {
		return nil, err
	}
	out, err := financeCreditNoteWithFact(ctx, tx.client, row)
	if err != nil {
		return nil, err
	}
	if err := tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	tx.sqlTx = nil
	return out, nil
}

func validateFinancePaymentTarget(payment *ent.FinancePayment, fact *ent.FinanceFact) error {
	if payment == nil || fact == nil || fact.CounterpartyID == nil || *fact.CounterpartyID != payment.CounterpartyID || fact.CounterpartyType != payment.CounterpartyType || fact.Currency != payment.Currency || (fact.Status != biz.OperationalFactStatusPosted && fact.Status != biz.OperationalFactStatusSettled) {
		return biz.ErrBadParam
	}
	if payment.Direction == biz.FinancePaymentDirectionReceipt && fact.FactType != biz.FinanceFactReceivable {
		return biz.ErrBadParam
	}
	if payment.Direction == biz.FinancePaymentDirectionDisbursement && fact.FactType != biz.FinanceFactPayable {
		return biz.ErrBadParam
	}
	return nil
}
func financeFactOutstanding(ctx context.Context, client *ent.Client, factID int, amount decimal.Decimal) (decimal.Decimal, error) {
	outstanding, err := financeFactOutstandingAmounts(ctx, client, []*ent.FinanceFact{{ID: factID, Amount: amount}})
	if err != nil {
		return decimal.Zero, err
	}
	return outstanding[factID], nil
}
func setFinanceFactSettlement(ctx context.Context, tx *inventoryDBTx, id int, settled bool, actorID int) error {
	if tx == nil || id <= 0 || actorID <= 0 {
		return biz.ErrBadParam
	}
	fact, err := tx.client.FinanceFact.Get(ctx, id)
	if err != nil {
		return err
	}
	targetStatus := biz.OperationalFactStatusPosted
	if settled {
		targetStatus = biz.OperationalFactStatusSettled
	}
	if fact.Status == targetStatus {
		return nil
	}
	expectedStatus := biz.OperationalFactStatusSettled
	if settled {
		expectedStatus = biz.OperationalFactStatusPosted
	}
	if fact.Status != expectedStatus {
		return biz.ErrBadParam
	}
	p := inventorySQLPlaceholders(tx.dialect, 6)
	var query string
	var args []any
	if settled {
		query = "UPDATE finance_facts SET status=" + p[0] + ", version=version+1, settled_at=" + p[1] + ", settled_by=" + p[2] + ", updated_at=CURRENT_TIMESTAMP WHERE id=" + p[3] + " AND status=" + p[4] + " AND version=" + p[5]
		args = []any{targetStatus, time.Now().UTC(), actorID, id, expectedStatus, fact.Version}
	} else {
		query = "UPDATE finance_facts SET status=" + p[0] + ", version=version+1, settled_at=NULL, settled_by=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=" + p[1] + " AND status=" + p[2] + " AND version=" + p[3]
		args = []any{targetStatus, id, expectedStatus, fact.Version}
	}
	result, err := tx.sqlTx.ExecContext(ctx, query, args...)
	if err != nil {
		return err
	}
	n, _ := result.RowsAffected()
	if n != 1 {
		return biz.ErrOperationalFactVersionConflict
	}
	return nil
}
func updateFinancePaymentStatus(ctx context.Context, tx *inventoryDBTx, id, version int, status string, at time.Time, actorID int, reason string) error {
	p := inventorySQLPlaceholders(tx.dialect, 7)
	var q string
	var args []any
	if status == biz.FinancePaymentStatusPosted {
		q = "UPDATE finance_payments SET status=" + p[0] + ", version=version+1, posted_at=" + p[1] + ", posted_by=" + p[2] + ", updated_at=" + p[3] + " WHERE id=" + p[4] + " AND version=" + p[5]
		args = []any{status, at, actorID, at, id, version}
	} else {
		q = "UPDATE finance_payments SET status=" + p[0] + ", version=version+1, reversed_at=" + p[1] + ", reversed_by=" + p[2] + ", reverse_reason=" + p[3] + ", updated_at=" + p[4] + " WHERE id=" + p[5] + " AND version=" + p[6]
		args = []any{status, at, actorID, reason, at, id, version}
	}
	res, err := tx.sqlTx.ExecContext(ctx, q, args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		return biz.ErrIdempotencyConflict
	}
	return nil
}
func (r *operationalFactRepo) GetFinancePayment(ctx context.Context, id int) (*biz.FinancePayment, error) {
	row, err := r.data.postgres.FinancePayment.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	return financePaymentWithAllocations(ctx, r.data.postgres, row)
}
func (r *operationalFactRepo) ListFinancePayments(ctx context.Context, filter biz.FinancePaymentFilter) ([]*biz.FinancePayment, int, error) {
	query := r.financePaymentListQuery(filter)
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	opts := businessListOrderOptions(filter.SortDirection)
	switch filter.SortBy {
	case biz.FinanceRecordSortAmount:
		query.Order(financepayment.ByCurrency(), financepayment.ByAmount(opts...))
	case biz.FinancePaymentSortNumber:
		query.Order(financepayment.ByPaymentNo(opts...))
	case biz.FinancePaymentSortOccurredAt:
		query.Order(financepayment.ByOccurredAt(opts...))
	default:
		query.Order(ent.Desc(financepayment.FieldOccurredAt))
	}
	rows, err := query.Order(ent.Desc(financepayment.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	out, err := financePaymentsWithAllocations(ctx, r.data.postgres, rows)
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *operationalFactRepo) financePaymentListQuery(filter biz.FinancePaymentFilter) *ent.FinancePaymentQuery {
	query := r.data.postgres.FinancePayment.Query()
	if filter.FinanceFactID > 0 {
		// Keep reversed allocations visible so this remains a relationship query,
		// rather than silently dropping the evidence used to correct a payment.
		query = query.Where(financepayment.HasAllocationsWith(financeallocation.FinanceFactID(filter.FinanceFactID)))
	}
	if filter.Currency != "" {
		query = query.Where(financepayment.Currency(filter.Currency))
	}
	if filter.DateFrom != "" {
		from, _, _ := biz.FinanceDateRange(filter.DateFrom, filter.DateFrom)
		query = query.Where(financepayment.OccurredAtGTE(from))
	}
	if filter.DateTo != "" {
		_, to, _ := biz.FinanceDateRange(filter.DateTo, filter.DateTo)
		query = query.Where(financepayment.OccurredAtLT(to))
	}
	if filter.AccountRef != "" {
		query = query.Where(financepayment.AccountRef(filter.AccountRef))
	}
	if filter.EvidenceRef != "" {
		query = query.Where(financepayment.EvidenceRef(filter.EvidenceRef))
	}

	if filter.Kind != "" {
		query = query.Where(financepayment.Kind(filter.Kind))
	}
	if filter.SourceType != "" {
		query = query.Where(financepayment.SourceType(filter.SourceType), financepayment.SourceID(filter.SourceID))
	}
	if filter.RefundOfPaymentID > 0 {
		query = query.Where(financepayment.RefundOfPaymentID(filter.RefundOfPaymentID))
	}
	if strings.TrimSpace(filter.Keyword) != "" {
		query = query.Where(businessDocumentKeyword("payment", filter.Keyword))
	}
	if filter.Status != "" {
		query = query.Where(financepayment.Status(filter.Status))
	}
	if filter.Direction != "" {
		query = query.Where(financepayment.Direction(filter.Direction))
	}
	if filter.CounterpartyType != "" {
		query = query.Where(financepayment.CounterpartyType(filter.CounterpartyType))
	}
	if filter.CounterpartyID > 0 {
		query = query.Where(financepayment.CounterpartyID(filter.CounterpartyID))
	}
	return query
}

func (r *operationalFactRepo) CountFinancePaymentsByStatus(ctx context.Context, filter biz.FinancePaymentFilter) (map[string]int, error) {
	filter.Status = ""
	return scanBusinessStatusCounts(ctx, r.financePaymentListQuery(filter).
		GroupBy(financepayment.FieldStatus).Aggregate(ent.Count()).Scan)
}

func (r *operationalFactRepo) GetFinanceCreditNote(ctx context.Context, id int) (*biz.FinanceCreditNote, error) {
	row, err := r.data.postgres.FinanceCreditNote.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	return financeCreditNoteWithFact(ctx, r.data.postgres, row)
}
func (r *operationalFactRepo) ListFinanceCreditNotes(ctx context.Context, filter biz.FinanceCreditNoteFilter) ([]*biz.FinanceCreditNote, int, error) {
	query := r.financeCreditNoteListQuery(filter)
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	opts := businessListOrderOptions(filter.SortDirection)
	switch filter.SortBy {
	case biz.FinanceRecordSortAmount:
		query.Order(financecreditnote.ByCurrency(), financecreditnote.ByAmount(opts...))
	case biz.FinanceCreditSortNumber:
		query.Order(financecreditnote.ByCreditNoteNo(opts...))
	default:
		query.Order(ent.Desc(financecreditnote.FieldCreatedAt))
	}
	rows, err := query.Order(ent.Desc(financecreditnote.FieldID)).Limit(filter.Limit).Offset(filter.Offset).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	out, err := financeCreditNotesWithFacts(ctx, r.data.postgres, rows)
	if err != nil {
		return nil, 0, err
	}
	ids := make([]int, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	if len(ids) > 0 {
		reversals, err := r.data.postgres.FinanceCreditNote.Query().Where(financecreditnote.ReversalOfCreditNoteIDIn(ids...)).Select(financecreditnote.FieldReversalOfCreditNoteID).All(ctx)
		if err != nil {
			return nil, 0, err
		}
		reversed := map[int]bool{}
		for _, row := range reversals {
			reversed[*row.ReversalOfCreditNoteID] = true
		}
		for _, item := range out {
			item.HasReversal = reversed[item.ID]
			switch {
			case item.HasReversal:
				item.ReversalBlockReason = "该账款调整已冲销"
			case item.ReversalOfCreditNoteID != nil:
				item.ReversalBlockReason = "冲销记录不能再次冲销"
			case item.Status != biz.FinanceAllocationStatusPosted:
				item.ReversalBlockReason = "仅已过账的调整可以冲销"
			case item.BalanceDirection == biz.FinanceAdjustmentIncrease && item.Amount.GreaterThan(item.FinanceFactOutstandingAmount):
				item.ReversalBlockReason = "当前未结余额不足，请先核对后续核销与调整"
			default:
				item.CanReverse = true
			}
		}
	}
	return out, total, nil
}

func (r *operationalFactRepo) financeCreditNoteListQuery(filter biz.FinanceCreditNoteFilter) *ent.FinanceCreditNoteQuery {
	query := r.data.postgres.FinanceCreditNote.Query()
	if filter.ReversalOfCreditNoteID > 0 {
		query.Where(financecreditnote.ReversalOfCreditNoteID(filter.ReversalOfCreditNoteID))
	}
	if strings.TrimSpace(filter.Keyword) != "" {
		query = query.Where(businessDocumentKeyword("credit", filter.Keyword))
	}
	if filter.Status != "" {
		query = query.Where(financecreditnote.Status(filter.Status))
	}
	if filter.FinanceFactID > 0 {
		query = query.Where(financecreditnote.FinanceFactID(filter.FinanceFactID))
	}
	return query
}

func (r *operationalFactRepo) CountFinanceCreditNotesByStatus(ctx context.Context, filter biz.FinanceCreditNoteFilter) (map[string]int, error) {
	filter.Status = ""
	return scanBusinessStatusCounts(ctx, r.financeCreditNoteListQuery(filter).
		GroupBy(financecreditnote.FieldStatus).Aggregate(ent.Count()).Scan)
}

func (r *operationalFactRepo) findFinancePaymentReplay(ctx context.Context, actorID int, key, hash string) (*biz.FinancePayment, bool, error) {
	return r.findFinancePaymentReplayWithClient(ctx, r.data.postgres, actorID, key, hash)
}
func (r *operationalFactRepo) findFinancePaymentReplayWithClient(ctx context.Context, client *ent.Client, actorID int, key, hash string) (*biz.FinancePayment, bool, error) {
	row, err := client.FinancePayment.Query().Where(financepayment.CreatedBy(actorID), financepayment.IdempotencyKey(key)).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if row.IdempotencyPayloadHash != hash {
		return nil, true, biz.ErrIdempotencyConflict
	}
	out, err := financePaymentWithAllocations(ctx, client, row)
	return out, true, err
}
func (r *operationalFactRepo) findFinanceCreditReplay(ctx context.Context, actorID int, key, hash string) (*biz.FinanceCreditNote, bool, error) {
	return r.findFinanceCreditReplayWithClient(ctx, r.data.postgres, actorID, key, hash)
}

func (r *operationalFactRepo) findFinanceCreditReplayWithClient(ctx context.Context, client *ent.Client, actorID int, key, hash string) (*biz.FinanceCreditNote, bool, error) {
	row, err := client.FinanceCreditNote.Query().Where(financecreditnote.CreatedBy(actorID), financecreditnote.IdempotencyKey(key)).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if row.IdempotencyPayloadHash != hash {
		return nil, true, biz.ErrIdempotencyConflict
	}
	out, err := financeCreditNoteWithFact(ctx, client, row)
	return out, true, err
}
func financePaymentWithAllocations(ctx context.Context, client *ent.Client, row *ent.FinancePayment) (*biz.FinancePayment, error) {
	items, err := financePaymentsWithAllocations(ctx, client, []*ent.FinancePayment{row})
	if err != nil {
		return nil, err
	}
	if len(items) != 1 {
		return nil, biz.ErrBadParam
	}
	return items[0], nil
}

type financeFactReadProjection struct {
	factNo            string
	factType          string
	originalAmount    decimal.Decimal
	outstandingAmount decimal.Decimal
}

func financeFactReadProjections(
	ctx context.Context,
	client *ent.Client,
	factIDs []int,
) (map[int]financeFactReadProjection, error) {
	uniqueIDs := make([]int, 0, len(factIDs))
	seen := make(map[int]struct{}, len(factIDs))
	for _, factID := range factIDs {
		if factID <= 0 {
			return nil, biz.ErrBadParam
		}
		if _, exists := seen[factID]; exists {
			continue
		}
		seen[factID] = struct{}{}
		uniqueIDs = append(uniqueIDs, factID)
	}
	if len(uniqueIDs) == 0 {
		return map[int]financeFactReadProjection{}, nil
	}
	facts, err := client.FinanceFact.Query().
		Where(financefact.IDIn(uniqueIDs...)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	if len(facts) != len(uniqueIDs) {
		return nil, biz.ErrBadParam
	}
	outstanding, err := financeFactOutstandingAmounts(ctx, client, facts)
	if err != nil {
		return nil, err
	}
	out := make(map[int]financeFactReadProjection, len(facts))
	for _, fact := range facts {
		out[fact.ID] = financeFactReadProjection{
			factNo:            fact.FactNo,
			factType:          fact.FactType,
			originalAmount:    fact.Amount,
			outstandingAmount: outstanding[fact.ID],
		}
	}
	return out, nil
}

func financePaymentsWithAllocations(
	ctx context.Context,
	client *ent.Client,
	rows []*ent.FinancePayment,
) ([]*biz.FinancePayment, error) {
	paymentIDs := make([]int, 0, len(rows))
	for _, row := range rows {
		if row == nil || row.ID <= 0 {
			return nil, biz.ErrBadParam
		}
		paymentIDs = append(paymentIDs, row.ID)
	}
	if len(paymentIDs) == 0 {
		return []*biz.FinancePayment{}, nil
	}
	allocations, err := client.FinanceAllocation.Query().
		Where(financeallocation.PaymentIDIn(paymentIDs...)).
		Order(ent.Asc(financeallocation.FieldID)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	allocationsByPayment := make(map[int][]*ent.FinanceAllocation, len(rows))
	factIDs := make([]int, 0, len(allocations))
	for _, allocation := range allocations {
		allocationsByPayment[allocation.PaymentID] = append(allocationsByPayment[allocation.PaymentID], allocation)
		factIDs = append(factIDs, allocation.FinanceFactID)
	}
	projections, err := financeFactReadProjections(ctx, client, factIDs)
	if err != nil {
		return nil, err
	}
	out := make([]*biz.FinancePayment, 0, len(rows))
	for _, row := range rows {
		payment := entFinancePaymentToBiz(row, allocationsByPayment[row.ID])
		for _, allocation := range payment.Allocations {
			projection, exists := projections[allocation.FinanceFactID]
			if !exists {
				return nil, biz.ErrBadParam
			}
			allocation.FinanceFactNo = projection.factNo
			allocation.FinanceFactType = projection.factType
			allocation.FinanceFactOriginalAmount = projection.originalAmount
			allocation.FinanceFactOutstandingAmount = projection.outstandingAmount
		}
		out = append(out, payment)
	}
	if err := populateFinancePaymentBalances(ctx, client, out, paymentIDs); err != nil {
		return nil, err
	}
	return out, nil
}

func financeCreditNoteWithFact(
	ctx context.Context,
	client *ent.Client,
	row *ent.FinanceCreditNote,
) (*biz.FinanceCreditNote, error) {
	items, err := financeCreditNotesWithFacts(ctx, client, []*ent.FinanceCreditNote{row})
	if err != nil {
		return nil, err
	}
	if len(items) != 1 {
		return nil, biz.ErrBadParam
	}
	return items[0], nil
}

func financeCreditNotesWithFacts(
	ctx context.Context,
	client *ent.Client,
	rows []*ent.FinanceCreditNote,
) ([]*biz.FinanceCreditNote, error) {
	factIDs := make([]int, 0, len(rows))
	for _, row := range rows {
		if row == nil || row.ID <= 0 || row.FinanceFactID <= 0 {
			return nil, biz.ErrBadParam
		}
		factIDs = append(factIDs, row.FinanceFactID)
	}
	projections, err := financeFactReadProjections(ctx, client, factIDs)
	if err != nil {
		return nil, err
	}
	out := make([]*biz.FinanceCreditNote, 0, len(rows))
	for _, row := range rows {
		projection, exists := projections[row.FinanceFactID]
		if !exists {
			return nil, biz.ErrBadParam
		}
		creditNote := entFinanceCreditNoteToBiz(row)
		creditNote.FinanceFactNo = projection.factNo
		creditNote.FinanceFactType = projection.factType
		creditNote.FinanceFactOriginalAmount = projection.originalAmount
		creditNote.FinanceFactOutstandingAmount = projection.outstandingAmount
		out = append(out, creditNote)
	}
	return out, nil
}
func entFinancePaymentToBiz(row *ent.FinancePayment, items []*ent.FinanceAllocation) *biz.FinancePayment {
	if row == nil {
		return nil
	}
	out := &biz.FinancePayment{Kind: row.Kind, SourceType: row.SourceType, SourceID: row.SourceID, RefundOfPaymentID: row.RefundOfPaymentID, PurposeNote: row.PurposeNote, ID: row.ID, PaymentNo: row.PaymentNo, Direction: row.Direction, Status: row.Status, CounterpartyType: row.CounterpartyType, CounterpartyID: row.CounterpartyID, Amount: row.Amount, Currency: row.Currency, AccountRef: row.AccountRef, EvidenceRef: row.EvidenceRef, IdempotencyKey: row.IdempotencyKey, IdempotencyPayloadHash: row.IdempotencyPayloadHash, Version: row.Version, OccurredAt: row.OccurredAt, ApprovedAt: row.ApprovedAt, ApprovedBy: row.ApprovedBy, RejectedAt: row.RejectedAt, RejectedBy: row.RejectedBy, RejectReason: row.RejectReason, PostedAt: row.PostedAt, PostedBy: row.PostedBy, CancelledAt: row.CancelledAt, CancelledBy: row.CancelledBy, CancelReason: row.CancelReason, ReversedAt: row.ReversedAt, ReversedBy: row.ReversedBy, ReverseReason: row.ReverseReason, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
	for _, a := range items {
		out.Allocations = append(out.Allocations, &biz.FinanceAllocation{Reason: a.Reason, ID: a.ID, PaymentID: a.PaymentID, FinanceFactID: a.FinanceFactID, Amount: a.Amount, Currency: a.Currency, Status: a.Status, ReversalOfAllocationID: a.ReversalOfAllocationID, IdempotencyKey: a.IdempotencyKey, CreatedBy: a.CreatedBy, CreatedAt: a.CreatedAt})
	}
	return out
}
func entFinanceCreditNoteToBiz(row *ent.FinanceCreditNote) *biz.FinanceCreditNote {
	if row == nil {
		return nil
	}
	return &biz.FinanceCreditNote{BalanceDirection: row.BalanceDirection, SourceType: row.SourceType, SourceID: row.SourceID, ID: row.ID, CreditNoteNo: row.CreditNoteNo, FinanceFactID: row.FinanceFactID, ReversalOfCreditNoteID: row.ReversalOfCreditNoteID, Amount: row.Amount, Currency: row.Currency, Status: row.Status, Reason: row.Reason, IdempotencyKey: row.IdempotencyKey, IdempotencyPayloadHash: row.IdempotencyPayloadHash, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt}
}
