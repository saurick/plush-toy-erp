-- migration-risk: maintenance
-- affected-table: production_facts, production_orders
-- expected-lock: ACCESS EXCLUSIVE while adding nullable review and handover columns and validating handover pairs
-- preflight: scripts/qa/database-constraint-preflight.sql
-- recovery: restore verified backup and prior runtime or apply a forward fix without removing signed records
-- maintenance-required: true

-- Modify "production_facts" table
ALTER TABLE "production_facts" ADD CONSTRAINT "production_facts_handover" CHECK (((handover_at IS NULL) AND (handover_by IS NULL)) OR (((fact_type)::text = 'REWORK'::text) AND (handover_at IS NOT NULL) AND (handover_by IS NOT NULL) AND (handover_by > 0))), ADD COLUMN "handover_at" timestamptz NULL, ADD COLUMN "handover_by" bigint NULL;
-- Modify "production_orders" table
ALTER TABLE "production_orders" ADD COLUMN "plan_review" jsonb NULL;
