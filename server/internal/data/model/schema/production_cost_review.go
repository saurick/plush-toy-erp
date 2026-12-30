package schema

import (
	"time"

	"entgo.io/ent"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// ProductionCostReview preserves the exact evidence and allocation approved for one work order and month.
type ProductionCostReview struct{ ent.Schema }

func (ProductionCostReview) Hooks() []ent.Hook {
	return []ent.Hook{rejectMutationOps(ent.OpUpdate|ent.OpUpdateOne|ent.OpDelete|ent.OpDeleteOne, "production_cost_reviews are immutable")}
}

func (ProductionCostReview) Fields() []ent.Field {
	return []ent.Field{
		field.Int("production_order_id").Positive().Immutable(),
		field.String("period").NotEmpty().MaxLen(7).Immutable(),
		field.Int("revision").Positive().Immutable(),
		field.Int("created_by").Positive().Immutable(),
		field.Time("created_at").Default(time.Now).Immutable(),
		field.String("idempotency_key").NotEmpty().MaxLen(128).Immutable(),
		field.String("payload_hash").MinLen(64).MaxLen(64).Immutable(),
		field.JSON("snapshot", map[string]any{}).Immutable(),
	}
}

func (ProductionCostReview) Edges() []ent.Edge {
	return []ent.Edge{
		edge.To("production_order", ProductionOrder.Type).Field("production_order_id").Required().Unique().Immutable(),
		edge.To("operator", AdminUser.Type).Field("created_by").Required().Unique().Immutable(),
	}
}

func (ProductionCostReview) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("production_order_id", "period", "revision").Unique(),
		index.Fields("created_by", "idempotency_key").Unique(),
		index.Fields("period", "production_order_id"),
	}
}
