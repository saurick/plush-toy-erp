package biz

import (
	_ "embed"
	"encoding/json"
	"errors"
	"testing"

	"github.com/shopspring/decimal"
)

//go:embed testdata/order-approval.json
var orderApprovalCases []byte

func TestOrderApprovalDecisionConsistency(t *testing.T) {
	var cases []struct {
		Key, Currency, Reason string
		Rule                  ApprovalCondition
		Amount                *decimal.Decimal
		Required              *bool
	}
	if err := json.Unmarshal(orderApprovalCases, &cases); err != nil || len(cases) == 0 {
		t.Fatalf("invalid approval vectors: %v", err)
	}
	for _, order := range []struct{ key, command string }{
		{ApprovalSettingSalesOrder, ProcessDomainCommandSalesOrderSubmit},
		{ApprovalSettingPurchaseOrder, ProcessDomainCommandPurchaseOrderSubmit},
	} {
		for _, row := range cases {
			t.Run(order.key+"/"+row.Key, func(t *testing.T) {
				node := &ProcessNodeInstance{PolicySnapshot: map[string]any{"approval_condition": row.Rule.Snapshot()}}
				command := &ProcessDomainCommandInput{CommandKey: order.command, Node: node}
				result := &ProcessDomainCommandResult{}
				err := ApplyOrderApprovalDecision(command, result, row.Currency, row.Amount, 1)
				decision := result.ApprovalDecision
				// Invalid configuration never reaches the frozen-condition decision table.
				if row.Reason == "invalid_condition" {
					if !errors.Is(err, ErrBadParam) || decision != nil || row.Required != nil {
						t.Fatalf("expected rejected condition, got %+v, err=%v", decision, err)
					}
					return
				}
				if err != nil || decision == nil || decision.ApprovalKey != order.key || row.Required == nil ||
					decision.Required != *row.Required || decision.Reason != row.Reason {
					t.Fatalf("expected %s, got %+v, err=%v", row.Reason, decision, err)
				}
			})
		}
	}
}
