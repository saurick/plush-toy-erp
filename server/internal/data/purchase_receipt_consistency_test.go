package data

import (
	_ "embed"
	"encoding/json"
	"slices"
	"testing"

	"server/internal/biz"
)

// The console reads the same expectations. Only this test runs the real ERP gate.
//
//go:embed testdata/receipt-gates.json
var receiptGateCases []byte

func TestPurchaseReceiptDecisionConsistency(t *testing.T) {
	var cases []struct{ Key, Gate string }
	if err := json.Unmarshal(receiptGateCases, &cases); err != nil {
		t.Fatal(err)
	}
	remaining := map[string]bool{"pass": true, "waiver": true, "wait": true, "reject": true}
	for _, row := range cases {
		if !remaining[row.Key] {
			t.Fatalf("unknown or duplicate receipt case %q", row.Key)
		}
		delete(remaining, row.Key)
		t.Run(row.Key, func(t *testing.T) {
			f := newPartialInboundFixture(t, "gate-"+row.Key)
			f.decide(t, 4, true)
			switch row.Key {
			case "pass":
				f.decide(t, 6, true)
			case "waiver":
				input := approximateQualityInspectionDecision(f.inspections[6].ID, biz.QualityInspectionResultConcession)
				if _, err := f.inv.PassQualityInspection(t.Context(), input); err != nil {
					t.Fatal(err)
				}
			case "reject":
				f.decide(t, 6, false)
			case "wait":
				// Keep the second inspection submitted.
			}
			gate, err := f.inv.EvaluatePurchaseReceiptQualityGate(t.Context(), f.receipt.ID)
			if err != nil {
				t.Fatal(err)
			}
			if gate.Outcome != row.Gate || !slices.Contains(gate.ReadyLineIDs, f.items[4].ID) ||
				slices.Contains(gate.ReadyLineIDs, f.items[6].ID) != (row.Gate == biz.PurchaseReceiptQualityGateReady) ||
				slices.Contains(gate.PendingLineIDs, f.items[6].ID) != (row.Gate == biz.PurchaseReceiptQualityGatePending) ||
				slices.Contains(gate.RejectedLineIDs, f.items[6].ID) != (row.Gate == biz.PurchaseReceiptQualityGateRejected) {
				t.Fatalf("expected A ready and B %s, got %+v", row.Gate, gate)
			}
		})
	}
	if len(remaining) > 0 {
		t.Fatalf("missing receipt cases: %v", remaining)
	}
}
