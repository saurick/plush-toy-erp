import { useEffect, useState } from 'react'
import { getPurchaseOrder, listAllPurchaseOrderItems } from '../../api/masterDataOrderApi.mjs'
import { materialPurchaseLines } from '../../utils/engineeringMaterialSummary.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'

async function readOrders(orders, commercial, signal) {
  const sources = []
  for (let i = 0; i < orders.length; i += 4) {
    if (signal.aborted) return
    const batch = await Promise.all(orders.slice(i, i + 4).map(async (source) => {
      const order = await getPurchaseOrder({ id: source.id }, { signal })
      if (!order || order.id !== source.id || order.purchase_order_no !== source.purchase_order_no ||
          order.supplier_id !== source.supplier_id) throw new Error('采购订单已变化')
      const page = await listAllPurchaseOrderItems({ purchase_order_id: order.id, expected_version: order.version }, { signal })
      return { order, lines: page.purchase_order_items }
    }))
    sources.push(...batch)
  }
  return materialPurchaseLines(sources, commercial)
}

export default function useMaterialPurchaseLines(request, profile, enabled, commercial) {
  const [attempt, setAttempt] = useState(null)
  const [result, setResult] = useState(null)
  const orders = JSON.stringify(request.purchase_orders || [])
  const scope = JSON.stringify([adminAccessRequestIdentity(profile), request.id, request.version, orders, commercial])
  const active = enabled && attempt?.scope === scope
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    readOrders(JSON.parse(orders), commercial, controller.signal).then(
      (lines) => { if (!controller.signal.aborted) setResult({ attempt, lines }) },
      () => { if (!controller.signal.aborted) setResult({ attempt, error: true }) }
    )
    return () => controller.abort()
  }, [active, attempt, orders, commercial])
  const current = active && result?.attempt === attempt ? result : null
  return {
    active,
loading: active && !current,
error: current?.error,
lines: current?.lines,
    read: () => setAttempt({ scope }),
close: () => setAttempt(null),
  }
}
