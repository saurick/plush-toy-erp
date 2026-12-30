package service

import "server/internal/biz"

func productionMaterialReturnFromParams(pm map[string]any) (*biz.ProductionMaterialReturnCreate, bool) {
	if !jsonRPCParamsAllowed(pm, "customer_key", "fact_no", "source_issue_id", "quantity", "reason", "idempotency_key", "occurred_at") {
		return nil, false
	}
	issueID, issueOK := getRequiredJSONRPCPositiveInt(pm, "source_issue_id")
	quantity, quantityOK := getRequiredJSONRPCNumeric20Scale6(pm, "quantity")
	factNo, factOK := productionOrderOptionalString(pm, "fact_no", 64)
	reason, reasonOK := productionOrderRequiredString(pm, "reason", 255)
	key, keyOK := productionOrderRequiredString(pm, "idempotency_key", 128)
	occurredAt, timeOK := productionOrderOptionalUnixTime(pm, "occurred_at")
	if !issueOK || !quantityOK || !factOK || !reasonOK || !keyOK || !timeOK {
		return nil, false
	}
	in := &biz.ProductionMaterialReturnCreate{SourceIssueID: issueID, Quantity: quantity, Reason: reason, IdempotencyKey: key}
	if factNo != nil {
		in.FactNo = *factNo
	}
	if occurredAt != nil {
		in.OccurredAt = *occurredAt
	}
	return in, true
}
