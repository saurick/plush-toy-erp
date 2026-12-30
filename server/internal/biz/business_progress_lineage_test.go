package biz

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestOrderLineageStageAccess(t *testing.T) {
	q := BusinessProgressQuery{Access: BusinessProgressAccess{Sales: true, Production: true, WIP: true}, Lineage: BusinessLineageAccess{Engineering: true, Purchase: true, Receipt: true, Commercial: true, ProductionFact: true, Shipment: true, Receivable: true, Invoice: true, Payment: true, Settlement: true}}
	full := NewBusinessLineage(q)
	for i, key := range []string{"sales_order", "procurement", "production", "quality_inbound", "shipment", "finance"} {
		if len(full.Stages) != 6 || full.Stages[i].Key != key || !full.Stages[i].Readable {
			t.Fatalf("missing %s", key)
		}
	}
	q.Lineage = BusinessLineageAccess{Commercial: true, Settlement: true}
	restricted := NewBusinessLineage(q)
	bytes, err := json.Marshal(restricted)
	if err != nil || len(restricted.Stages) != 5 || restricted.Commercial || restricted.Settlement || restricted.Finance || strings.Contains(string(bytes), `"stage_key":"finance"`) {
		t.Fatalf("permission leakage: %s", bytes)
	}
}
