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

// ProductionOrderMaterialRequirement keeps the original BOM demand and the
// current production-order amendment. Issued quantities come from posted facts.
type ProductionOrderMaterialRequirement struct {
	ent.Schema
}

func (ProductionOrderMaterialRequirement) Hooks() []ent.Hook {
	return []ent.Hook{
		rejectMutationOps(
			ent.OpDelete|ent.OpDeleteOne,
			"production order material requirements retain their release snapshots",
		),
	}
}

func (ProductionOrderMaterialRequirement) Annotations() []schema.Annotation {
	return []schema.Annotation{
		entsql.Annotation{Checks: map[string]string{
			"production_order_material_requirements_unit_quantity_positive":    "unit_quantity_snapshot > 0",
			"production_order_material_requirements_loss_rate_non_negative":    "loss_rate_snapshot >= 0",
			"production_order_material_requirements_planned_quantity_positive": "planned_quantity > 0",
			"production_order_material_requirements_revised_quantity_positive": "revised_quantity IS NULL OR revised_quantity > 0",
			"production_order_material_requirements_replacement_bundle": `
((replacement_material_id IS NULL AND replacement_material_code IS NULL AND replacement_material_name IS NULL)
 OR (replacement_material_id IS NOT NULL AND replacement_material_id <> material_id
     AND replacement_material_code IS NOT NULL AND replacement_material_name IS NOT NULL))`,
		}},
	}
}

func (ProductionOrderMaterialRequirement) Fields() []ent.Field {
	return []ent.Field{
		field.Int("production_order_id").Positive().Immutable(),
		field.Int("production_order_item_id").Positive().Immutable(),
		field.Int("bom_header_id").Positive().Immutable(),
		field.Int("bom_item_id").Positive().Immutable(),
		field.Int("material_id").Positive().Immutable(),
		field.Int("unit_id").Positive().Immutable(),
		immutableBOMDecimalField("unit_quantity_snapshot"),
		immutableBOMDecimalField("loss_rate_snapshot"),
		immutableDecimalQuantityField("planned_quantity"),
		optionalDecimalField("revised_quantity"),
		field.Int("replacement_material_id").Optional().Nillable().Positive(),
		field.String("replacement_material_code").Optional().Nillable().NotEmpty().MaxLen(64),
		field.String("replacement_material_name").Optional().Nillable().NotEmpty().MaxLen(255),
		field.String("material_code_snapshot").NotEmpty().MaxLen(64).Immutable(),
		field.String("material_name_snapshot").NotEmpty().MaxLen(255).Immutable(),
		field.String("unit_code_snapshot").NotEmpty().MaxLen(32).Immutable(),
		field.String("unit_name_snapshot").NotEmpty().MaxLen(64).Immutable(),
		field.Time("created_at").Default(time.Now).Immutable(),
		field.Time("updated_at").Default(time.Now).UpdateDefault(time.Now),
	}
}

func (ProductionOrderMaterialRequirement) Edges() []ent.Edge {
	return []ent.Edge{
		edge.From("production_order", ProductionOrder.Type).
			Ref("material_requirements").
			Field("production_order_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.From("production_order_item", ProductionOrderItem.Type).
			Ref("material_requirements").
			Field("production_order_item_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.From("bom_header", BOMHeader.Type).
			Ref("production_order_material_requirements").
			Field("bom_header_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.From("bom_item", BOMItem.Type).
			Ref("production_order_material_requirements").
			Field("bom_item_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.From("material", Material.Type).
			Ref("production_order_material_requirements").
			Field("material_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.From("unit", Unit.Type).
			Ref("production_order_material_requirements").
			Field("unit_id").
			Required().
			Unique().
			Immutable().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.To("replacement_material", Material.Type).
			Field("replacement_material_id").
			Unique().
			Annotations(entsql.OnDelete(entsql.NoAction)),
		edge.To("production_wip_outsourcing_allocations", ProductionWIPOutsourcingAllocation.Type).
			Annotations(entsql.OnDelete(entsql.NoAction)),
	}
}

func (ProductionOrderMaterialRequirement) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("production_order_item_id", "bom_item_id").Unique(),
		index.Fields("production_order_id", "production_order_item_id"),
		index.Fields("material_id", "unit_id"),
	}
}
