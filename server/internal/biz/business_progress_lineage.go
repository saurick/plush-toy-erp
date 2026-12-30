package biz

// Lineage rights are computed by the dispatcher. They are not request parameters.
type BusinessLineageAccess struct {
	Returns, Adjustments, Exception, InvoiceCheck                    bool
	SalesAmount, Engineering, Purchase, Receipt, Commercial, Quality bool
	ProductionFact, Outsourcing, OutsourcingFact, Shipment           bool
	Receivable, Invoice, Payment, Settlement                         bool
}

type BusinessLineageEdge struct {
	From     string `json:"from_key"`
	To       string `json:"to_key"`
	Relation string `json:"relation"`
	Quantity string `json:"quantity,omitempty"`
	Unit     string `json:"unit,omitempty"`
	Loop     bool   `json:"is_loop"`
}

type BusinessLineage struct {
	Nodes       []BusinessLineageDocument `json:"nodes"`
	Edges       []BusinessLineageEdge     `json:"edges"`
	Restricted  bool                      `json:"restricted"`
	Truncated   bool                      `json:"truncated"`
	Finance     bool                      `json:"finance_visible"`
	Commercial  bool                      `json:"procurement_amounts_visible"`
	SalesAmount bool                      `json:"sales_amounts_visible"`
	Settlement  bool                      `json:"settlement_amounts_visible"`
	Stages      []BusinessLineageStage    `json:"stages"`
}
type BusinessLineageStage struct {
	ProgressDwell
	Restricted  bool                      `json:"restricted"`
	PlannedDate string                    `json:"planned_date,omitempty"`
	Actual      string                    `json:"actual_state,omitempty"`
	Key         string                    `json:"stage_key"`
	Readable    bool                      `json:"readable"`
	Count       int                       `json:"document_count"`
	Truncated   bool                      `json:"truncated"`
	Documents   []BusinessLineageDocument `json:"documents"`
}
type BatchTransition struct {
	Status string `json:"status"`
	At     int64  `json:"at"`
}

type BusinessLineageDocument struct {
	Transitions        []BatchTransition `json:"transitions,omitempty"`
	InvoiceDifference  bool              `json:"invoice_difference,omitempty"`
	CustomerInspection bool              `json:"customer_inspection,omitempty"`
	ProgressDwell
	NodeKey   string `json:"node_key"`
	StageKey  string `json:"stage_key"`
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
	out.Nodes, out.Edges = []BusinessLineageDocument{}, []BusinessLineageEdge{}
	out.Settlement = out.Finance && a.Settlement
	add := func(key string, readable bool) {
		out.Stages = append(out.Stages, BusinessLineageStage{Key: key, Readable: readable, Restricted: !readable, Documents: []BusinessLineageDocument{}})
	}
	add("sales_order", q.Access.Sales)
	add("procurement", a.Engineering || a.Purchase)
	add("production", q.Access.Production)
	add("quality_inbound", q.Access.Production && (a.ProductionFact || (q.Access.WIP && a.Quality)))
	add("shipment", a.Shipment)
	if out.Finance {
		add("finance", true)
	}
	out.Restricted = !out.Finance
	for i := range out.Stages {
		s := &out.Stages[i]
		switch s.Key {
		case "procurement":
			s.Restricted = !a.Engineering || !a.Purchase || !a.Receipt || !a.Returns || !a.Adjustments || !a.Quality || !q.FullWarehouse
		case "production":
			s.Restricted = !s.Readable || !q.Access.WIP || !a.ProductionFact || !a.Outsourcing || !a.OutsourcingFact || !a.Exception || !q.FullWarehouse
		case "quality_inbound":
			s.Restricted = !s.Readable || !q.Access.WIP || !a.ProductionFact || !a.Quality || !q.FullWarehouse
		case "finance":
			s.Restricted = !a.Receivable || !a.Invoice || !a.Payment
		}
		out.Restricted = out.Restricted || s.Restricted
	}
	return out
}
