export function workflowOrderScopeFixture(no = 'SO-STYLE-L1') {
  const key = 'orders:1'
  return { source_key: key, sources: [{ key, kind: 'sales_order', no }] }
}
