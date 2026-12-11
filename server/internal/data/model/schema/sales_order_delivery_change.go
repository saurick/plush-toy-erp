package schema

import (
	"time"

	"entgo.io/ent"
	"entgo.io/ent/dialect/entsql"
	"entgo.io/ent/schema"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// SalesOrderDeliveryChange records a decision about an open line's outstanding
// commitment and supplies the current promise when that decision is effective.
type SalesOrderDeliveryChange struct{ ent.Schema }

func (SalesOrderDeliveryChange) Fields() []ent.Field {
	return []ent.Field{
		field.Int("sales_order_item_id").Positive().Immutable(),
		field.String("status").MaxLen(24),
		field.Time("previous_delivery_date").Optional().Nillable().Immutable(),
		field.Time("new_delivery_date").Immutable(),
		immutableDecimalQuantityField("requested_remaining_quantity"),
		optionalDecimalField("reviewed_remaining_quantity"),
		field.String("reason").NotEmpty().Immutable(),
		field.String("customer_evidence").NotEmpty().Immutable(),
		field.String("request_key").NotEmpty().MaxLen(128).Immutable(),
		field.Int("requested_by").Positive().Immutable(),
		field.Time("requested_at").Default(time.Now).Immutable(),
		field.Int("reviewed_by").Optional().Nillable().Positive(),
		field.Time("reviewed_at").Optional().Nillable(),
	}
}

func (SalesOrderDeliveryChange) Edges() []ent.Edge {
	return []ent.Edge{
		edge.To("sales_order_item", SalesOrderItem.Type).Field("sales_order_item_id").Required().Unique().
			Immutable().Annotations(entsql.OnDelete(entsql.NoAction)),
	}
}

func (SalesOrderDeliveryChange) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("sales_order_item_id", "request_key").Unique(),
		index.Fields("sales_order_item_id", "status", "id"),
		index.Fields("sales_order_item_id").Unique().Annotations(entsql.IndexWhere("status = 'pending'")),
	}
}

func (SalesOrderDeliveryChange) Annotations() []schema.Annotation {
	return []schema.Annotation{entsql.Annotation{Checks: map[string]string{
		"sales_delivery_changes_status":      "status IN ('pending','confirmed','no_remainder','source_closed','quantity_reopened')",
		"sales_delivery_changes_request_qty": "requested_remaining_quantity > 0",
		"sales_delivery_changes_review": "((status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND reviewed_remaining_quantity IS NULL) OR " +
			"(status <> 'pending' AND reviewed_by IS NOT NULL AND requested_by <> reviewed_by AND reviewed_at IS NOT NULL AND " +
			"reviewed_remaining_quantity IS NOT NULL AND reviewed_remaining_quantity >= 0))",
		"sales_delivery_changes_confirmed_qty": "status <> 'confirmed' OR (reviewed_remaining_quantity > 0 AND reviewed_remaining_quantity <= requested_remaining_quantity)",
	}}}
}
