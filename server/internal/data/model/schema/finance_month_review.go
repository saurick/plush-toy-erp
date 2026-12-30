package schema

import (
	"time"

	"entgo.io/ent"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// FinanceMonthReview records a checklist decision, never a posting or a period lock.
type FinanceMonthReview struct{ ent.Schema }

func (FinanceMonthReview) Hooks() []ent.Hook {
	return []ent.Hook{rejectMutationOps(ent.OpUpdate|ent.OpUpdateOne|ent.OpDelete|ent.OpDeleteOne, "finance_month_reviews are immutable")}
}

func (FinanceMonthReview) Fields() []ent.Field {
	return []ent.Field{
		field.String("period").NotEmpty().MaxLen(7).Immutable(),
		field.String("item").NotEmpty().MaxLen(16).Immutable(),
		field.Int("revision").Positive().Immutable(),
		field.Bool("confirmed").Immutable(),
		field.String("note").NotEmpty().MaxLen(255).Immutable(),
		field.String("basis").MinLen(64).MaxLen(64).Immutable(),
		field.JSON("counts", map[string]int{}).Immutable(),
		field.JSON("evidence", map[string]any{}).Optional().Immutable(),
		field.Int("created_by").Positive().Immutable(),
		field.Time("created_at").Default(time.Now).Immutable(),
		field.String("idempotency_key").NotEmpty().MaxLen(128).Immutable(),
	}
}

func (FinanceMonthReview) Edges() []ent.Edge {
	return []ent.Edge{edge.To("operator", AdminUser.Type).Field("created_by").Required().Unique().Immutable()}
}

func (FinanceMonthReview) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("period", "item", "revision").Unique(),
		index.Fields("created_by", "idempotency_key").Unique(),
	}
}
