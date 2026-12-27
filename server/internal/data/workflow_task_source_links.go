package data

// Only persisted foreign keys link records; workflow payloads never supply identity.
// Materialize the two keys once so the four inspection paths cannot rescan
// all visible tasks for each matching inspection in a nested loop.
const workflowTaskSourceLinksCTE = `quality_source_tasks AS MATERIALIZED (
 SELECT id,source_id FROM visible_tasks WHERE lower(source_type)='quality_inspection'
), finance_task_sources AS (
 SELECT t.id AS task_id,COALESCE(p.source_type,original.source_type) AS source_type,COALESCE(p.source_id,original.source_id) AS source_id
 FROM visible_tasks t JOIN finance_payments p ON lower(t.source_type)='finance_payment' AND t.source_id=p.id
 LEFT JOIN finance_payments original ON original.id=p.refund_of_payment_id
 UNION
 SELECT t.id,lower(f.source_type),f.source_id FROM visible_tasks t
 JOIN finance_payments p ON lower(t.source_type)='finance_payment' AND t.source_id=p.id
 JOIN finance_allocations a ON a.payment_id=COALESCE(p.refund_of_payment_id,p.id)
 JOIN finance_facts f ON f.id=a.finance_fact_id
), outsourcing_task_contracts AS (
 SELECT t.id AS task_id,t.source_id AS order_id,0 AS line_id,TRUE AS whole_contract
 FROM visible_tasks t WHERE lower(t.source_type)='outsourcing_order'
 UNION ALL
 SELECT x.task_id,x.source_id,0,TRUE FROM finance_task_sources x WHERE x.source_type='outsourcing_order'
 UNION ALL
 SELECT x.task_id,f.source_id,f.source_line_id,FALSE FROM (
  SELECT t.id AS task_id,t.source_id AS fact_id FROM visible_tasks t WHERE lower(t.source_type)='outsourcing_fact'
  UNION ALL
  SELECT t.id,q.source_id FROM quality_source_tasks t JOIN quality_inspections q ON t.source_id=q.id
  WHERE q.source_type='OUTSOURCING_FACT'
  UNION ALL
  SELECT x.task_id,x.source_id FROM finance_task_sources x WHERE x.source_type='outsourcing_fact'
 ) x JOIN outsourcing_facts f ON f.id=x.fact_id AND f.source_type='OUTSOURCING_ORDER'
), production_task_lines AS (
 SELECT t.id AS task_id,pi.id AS item_id FROM visible_tasks t
 JOIN production_order_items pi ON lower(t.source_type) IN ('production_order','production-orders') AND t.source_id=pi.production_order_id
 UNION
 SELECT t.id,b.production_order_item_id FROM visible_tasks t JOIN production_wip_batches b
 ON lower(t.source_type)='production_wip_batch' AND t.source_id=b.id
 UNION
 SELECT t.id,p.production_order_item_id FROM visible_tasks t JOIN production_packaging_confirmations p
 ON lower(t.source_type)='production_packaging_confirmation' AND t.source_id=p.id
 UNION
 SELECT t.id,f.source_line_id FROM visible_tasks t JOIN production_facts f
 ON lower(t.source_type) IN ('production_fact','production-progress') AND t.source_id=f.id
 WHERE f.source_type='PRODUCTION_ORDER' AND f.fact_type='FINISHED_GOODS_RECEIPT'
 UNION
 SELECT t.id,m.production_order_item_id FROM visible_tasks t JOIN production_facts f
 ON lower(t.source_type) IN ('production_fact','production-progress') AND t.source_id=f.id
 JOIN production_order_material_requirements m ON m.id=f.source_line_id
 WHERE f.source_type='PRODUCTION_ORDER' AND f.fact_type='MATERIAL_ISSUE'
 UNION
 SELECT t.id,c.source_line_id FROM visible_tasks t JOIN production_facts f
 ON lower(t.source_type) IN ('production_fact','production-progress') AND t.source_id=f.id
 JOIN production_facts c ON f.source_type='PRODUCTION_FACT' AND f.source_id=c.id
 WHERE f.fact_type='REWORK' AND c.source_type='PRODUCTION_ORDER' AND c.fact_type='FINISHED_GOODS_RECEIPT'
 UNION
 SELECT t.id,b.production_order_item_id FROM quality_source_tasks t JOIN quality_inspections q
 ON t.source_id=q.id JOIN production_wip_batches b ON b.id=q.production_wip_batch_id
 UNION
 SELECT x.task_id,b.production_order_item_id FROM outsourcing_task_contracts x
 JOIN outsourcing_orders o ON o.id=x.order_id JOIN production_wip_batches b ON b.id=o.source_wip_batch_id
 UNION
 SELECT x.task_id,b.production_order_item_id FROM outsourcing_task_contracts x
 JOIN outsourcing_order_items i ON i.outsourcing_order_id=x.order_id AND (x.whole_contract OR i.id=x.line_id)
 JOIN production_wip_outsourcing_allocations a ON a.outsourcing_order_item_id=i.id
 JOIN production_wip_batches b ON b.id=a.production_wip_batch_id
),
purchase_task_orders AS (
 SELECT t.id AS task_id,p.id AS purchase_order_id FROM visible_tasks t JOIN purchase_orders p
 ON lower(t.source_type)='purchase_order' AND t.source_id=p.id
 UNION
 SELECT t.id,pi.purchase_order_id FROM visible_tasks t JOIN purchase_receipt_items r
 ON lower(t.source_type)='purchase_receipt' AND t.source_id=r.receipt_id
 JOIN purchase_order_items pi ON pi.id=r.purchase_order_item_id
 UNION
 SELECT t.id,pi.purchase_order_id FROM quality_source_tasks t JOIN quality_inspections q
 ON t.source_id=q.id
 JOIN purchase_receipt_items r ON r.id=q.purchase_receipt_item_id JOIN purchase_order_items pi ON pi.id=r.purchase_order_item_id
 UNION
 SELECT t.id,pi.purchase_order_id FROM visible_tasks t JOIN purchase_rejection_dispositions d
 ON lower(t.source_type)='purchase_rejection_disposition' AND t.source_id=d.id
 JOIN purchase_receipt_items r ON r.id=d.purchase_receipt_item_id JOIN purchase_order_items pi ON pi.id=r.purchase_order_item_id
 UNION
 SELECT x.task_id,p.id FROM finance_task_sources x JOIN purchase_orders p ON x.source_type='purchase_order' AND x.source_id=p.id
 UNION
 SELECT x.task_id,pi.purchase_order_id FROM finance_task_sources x
 JOIN purchase_receipt_items r ON x.source_type='purchase_receipt' AND r.receipt_id=x.source_id
 JOIN purchase_order_items pi ON pi.id=r.purchase_order_item_id
),
task_sources AS (
 SELECT t.id AS task_id, 'orders' AS view_key, s.id AS board_id FROM visible_tasks t
 JOIN sales_orders s ON lower(t.source_type)='sales_order' AND t.source_id=s.id
 UNION
 SELECT x.task_id,'orders',s.id FROM finance_task_sources x JOIN sales_orders s ON x.source_type='sales_order' AND x.source_id=s.id
 UNION
 SELECT x.task_id,'orders',s.sales_order_id FROM finance_task_sources x JOIN shipments s ON x.source_type='shipment' AND x.source_id=s.id WHERE s.sales_order_id IS NOT NULL
 UNION
 SELECT x.task_id,'purchase',x.purchase_order_id FROM purchase_task_orders x
 UNION
 SELECT t.id, 'production', p.id FROM visible_tasks t
 JOIN production_orders p ON lower(t.source_type) IN ('production_order','production-orders') AND t.source_id=p.id
 UNION
 SELECT t.id, 'orders', si.sales_order_id FROM visible_tasks t
 JOIN production_order_items pi ON lower(t.source_type) IN ('production_order','production-orders') AND t.source_id=pi.production_order_id
 JOIN sales_order_items si ON si.id=pi.sales_order_item_id
 UNION
 SELECT t.id, 'orders', s.sales_order_id FROM visible_tasks t
 JOIN shipments s ON lower(t.source_type) IN ('shipment','shipments') AND t.source_id=s.id WHERE s.sales_order_id IS NOT NULL
 UNION
 SELECT t.id,'orders',s.sales_order_id FROM quality_source_tasks t
 JOIN quality_inspections q ON t.source_id=q.id
 JOIN shipments s ON q.source_type='SHIPMENT' AND q.inspection_type='FINISHED_GOODS' AND s.id=q.source_id
 WHERE s.sales_order_id IS NOT NULL
 UNION
 SELECT t.id, 'orders', r.sales_order_id FROM visible_tasks t
 JOIN engineering_material_requests r ON lower(t.source_type)='engineering_material_request' AND t.source_id=r.id
 UNION
 SELECT t.id, 'production', e.production_order_id FROM visible_tasks t
 JOIN production_exception_decisions e ON lower(t.source_type)='production_exception_decision' AND t.source_id=e.id
 UNION
 SELECT t.id, 'orders', si.sales_order_id FROM visible_tasks t
 JOIN production_exception_decisions e ON lower(t.source_type)='production_exception_decision' AND t.source_id=e.id
 JOIN production_order_items pi ON pi.id=e.production_order_item_id JOIN sales_order_items si ON si.id=pi.sales_order_item_id
 UNION
 SELECT x.task_id,'production',pi.production_order_id FROM production_task_lines x JOIN production_order_items pi ON pi.id=x.item_id
 UNION
 SELECT x.task_id,'orders',si.sales_order_id FROM production_task_lines x JOIN production_order_items pi ON pi.id=x.item_id
 JOIN sales_order_items si ON si.id=pi.sales_order_item_id
 UNION
 SELECT x.task_id,'orders',r.sales_order_id FROM purchase_task_orders x JOIN purchase_orders p ON p.id=x.purchase_order_id
 JOIN engineering_material_requests r ON r.id=p.engineering_material_request_id
)`
