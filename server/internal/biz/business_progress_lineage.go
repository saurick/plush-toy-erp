package biz

// Lineage rights are computed by the dispatcher. They are not request parameters.
type BusinessLineageAccess struct {
	SalesAmount, Engineering, Purchase, Receipt, Commercial, Quality bool
	ProductionFact, Outsourcing, OutsourcingFact, Shipment           bool
	Receivable, Invoice, Payment, Settlement                         bool
}

type BusinessLineage struct {
	Finance     bool                   `json:"finance_visible"`
	Commercial  bool                   `json:"procurement_amounts_visible"`
	SalesAmount bool                   `json:"sales_amounts_visible"`
	Settlement  bool                   `json:"settlement_amounts_visible"`
	Stages      []BusinessLineageStage `json:"stages"`
}
type BusinessLineageStage struct {
	Key       string                    `json:"stage_key"`
	Readable  bool                      `json:"readable"`
	Count     int                       `json:"document_count"`
	Truncated bool                      `json:"truncated"`
	Documents []BusinessLineageDocument `json:"documents"`
}
type BusinessLineageDocument struct {
	ID        int    `json:"id"`
	Type      string `json:"document_type"`
	Number    string `json:"number"`
	Upstream  string `json:"upstream_number"`
	Status    string `json:"status"`
	Date      string `json:"business_date"`
	Detail    string `json:"detail"`
	Quantity  string `json:"quantity,omitempty"`
	Unit      string `json:"unit,omitempty"`
	UnitPrice string `json:"unit_price_text,omitempty"`
	Amount    string `json:"amount_text,omitempty"`
	Balance   string `json:"balance_text,omitempty"`
}

// A hidden segment is distinct from a readable segment with no documents.
func NewBusinessLineage(q BusinessProgressQuery) *BusinessLineage {
	a := q.Lineage
	out := &BusinessLineage{Finance: a.Payment || a.Receivable || a.Invoice, Commercial: a.Commercial && a.Purchase, SalesAmount: a.SalesAmount}
	out.Settlement = out.Finance && a.Settlement
	add := func(key string, readable bool) {
		out.Stages = append(out.Stages, BusinessLineageStage{Key: key, Readable: readable, Documents: []BusinessLineageDocument{}})
	}
	add("sales_order", q.Access.Sales)
	add("procurement", a.Engineering || a.Purchase)
	add("production", q.Access.Production)
	add("quality_inbound", q.Access.Production && (a.ProductionFact || (q.Access.WIP && a.Quality)))
	add("shipment", a.Shipment)
	if out.Finance {
		add("finance", true)
	}
	return out
}
