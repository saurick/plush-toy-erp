-- migration-risk: maintenance
-- affected-table: quality_inspections
-- expected-lock: ACCESS EXCLUSIVE while validating the gate and lifecycle constraint
-- preflight: scripts/qa/database-constraint-preflight.sql
-- recovery: restore verified pre-upgrade backup and matching runtime, preserving inspection evidence
-- maintenance-required: true

-- Modify "quality_inspections" table
ALTER TABLE "quality_inspections" DROP CONSTRAINT "quality_inspections_production_gate_allowed", ADD CONSTRAINT "quality_inspections_production_gate_allowed" CHECK ((gate_code IS NULL) OR ((gate_code)::text = ANY ((ARRAY['CUT_PIECE'::character varying, 'SHELL'::character varying, 'FINISHED_GOODS'::character varying, 'SAMPLING'::character varying, 'CUSTOMER_ACCEPTANCE'::character varying])::text[])) OR (((gate_code)::text = 'NEEDLE'::text) AND ((status)::text = ANY ((ARRAY['PASSED'::character varying, 'REJECTED'::character varying, 'CANCELLED'::character varying])::text[]))));
