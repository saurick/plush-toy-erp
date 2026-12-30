package schema

import (
	"context"
	"errors"
	"time"

	"entgo.io/ent"
	"entgo.io/ent/dialect/entsql"
	"entgo.io/ent/dialect/sql"
	"entgo.io/ent/schema"
	"entgo.io/ent/schema/edge"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// SalesOrderDeliveryChange records a decision about an open line's outstanding
// commitment and supplies the current promise when that decision is effective.
type SalesOrderDeliveryChange struct{ ent.Schema }

func (SalesOrderDeliveryChange) Hooks() []ent.Hook {
	return []ent.Hook{
		rejectMutationOps(ent.OpDelete|ent.OpDeleteOne|ent.OpUpdate, "delivery changes cannot be deleted or bulk updated"),
		func(next ent.Mutator) ent.Mutator {
			return ent.MutateFunc(func(ctx context.Context, m ent.Mutation) (ent.Value, error) {
				if m.Op().Is(ent.OpUpdateOne) {
					// A review records the decision, quantity, reviewer and time together.
					fields := [...]string{"status", "reviewed_by", "reviewed_at", "reviewed_remaining_quantity"}
					if len(m.Fields()) != len(fields) || len(m.ClearedFields()) != 0 || len(m.AddedFields()) != 0 || mutationTouchesEdges(m) {
						return nil, errors.New("only a complete delivery change review is allowed")
					}
					for _, field := range fields {
						if _, ok := m.Field(field); !ok {
							return nil, errors.New("missing delivery change review field: " + field)
						}
					}
					// Check the persisted state atomically, even for a stale UpdateOne entity.
					update, ok := m.(interface{ WhereP(...func(*sql.Selector)) })
					if !ok {
						return nil, errors.New("delivery review requires a conditional update")
					}
					update.WhereP(sql.FieldEQ("status", "pending"))
				}
				return next.Mutate(ctx, m)
			})
		},
	}
}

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
