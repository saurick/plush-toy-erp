\set ON_ERROR_STOP on

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM production_facts
    WHERE fact_type NOT IN ('MATERIAL_ISSUE', 'FINISHED_GOODS_RECEIPT', 'REWORK')
  ) THEN
    RAISE EXCEPTION 'Existing production facts contain an unsupported type';
  END IF;

  IF EXISTS (
    SELECT 1 FROM production_order_events
    WHERE command_key NOT IN ('CREATE', 'SAVE', 'RELEASE', 'CLOSE', 'CANCEL')
       OR (command_key NOT IN ('CLOSE', 'CANCEL') AND reason IS NOT NULL)
       OR (command_key = 'CANCEL' AND (reason IS NULL OR length(trim(reason)) NOT BETWEEN 1 AND 255))
  ) THEN
    RAISE EXCEPTION 'Existing production order events contain an unsupported command or reason';
  END IF;
END $$;
