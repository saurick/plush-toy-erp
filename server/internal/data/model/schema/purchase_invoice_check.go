package schema

import (
	"time"

	"entgo.io/ent"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// Each revision captures the supplier invoice allocations for one receipt and
// the comparison at that time. This evidence never changes a payable or payment.
type PurchaseInvoiceCheck struct{ ent.Schema }

func (PurchaseInvoiceCheck) Hooks() []ent.Hook {
	return []ent.Hook{rejectMutationOps(ent.OpUpdate|ent.OpUpdateOne|ent.OpDelete|ent.OpDeleteOne, "purchase invoice checks are immutable; append a revision instead")}
}

func (PurchaseInvoiceCheck) Fields() []ent.Field {
	return []ent.Field{
		field.Int("receipt_id").Positive().Immutable(),
		field.Int("revision").Positive().Immutable(),
		field.Int("created_by").Positive().Immutable(),
		field.Time("created_at").Default(time.Now).Immutable(),
		field.String("idempotency_key").NotEmpty().MaxLen(128).Immutable(),
		field.String("payload_hash").MinLen(64).MaxLen(64).Immutable(),
		field.JSON("snapshot", map[string]any{}).Immutable(),
	}
}
func (PurchaseInvoiceCheck) Edges() []ent.Edge {
	return []ent.Edge{
		edge.To("receipt", PurchaseReceipt.Type).Field("receipt_id").Unique().Required().Immutable(),
		edge.To("operator", AdminUser.Type).Field("created_by").Unique().Required().Immutable(),
	}
}
func (PurchaseInvoiceCheck) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("receipt_id", "revision").Unique(),
		index.Fields("created_by", "idempotency_key").Unique(),
	}
}
