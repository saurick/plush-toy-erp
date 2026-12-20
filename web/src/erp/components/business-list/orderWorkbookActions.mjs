import { listAllPurchaseReceipts } from '../../api/purchaseApi.mjs'
import { listAllQualityInspections } from '../../api/qualityApi.mjs'
import { getProductionOrder } from '../../api/productionOrderApi.mjs'
import { getProductionWip } from '../../api/productionWipApi.mjs'
import {
  listAllOutsourcingFacts,
  listAllProductionFacts,
} from '../../api/operationalFactApi.mjs'
import { listAllUnits } from '../../api/masterDataOrderApi.mjs'
import { collectDetails } from '../../utils/detailWorkbook.mjs'
import { PRODUCTION_ORDER_STATUS } from '../../utils/productionOrderModel.mjs'
import {
  purchaseSheets,
  appendPurchase,
  checkSource,
  manufacturingSheets,
  appendManufacturing,
} from '../../utils/operationWorkbooks.mjs'
import {
  factTypeLabel,
  STATUS_OPTIONS,
} from '../operational-facts/operationalFactPageConfig.mjs'

async function loadUnits(signal) {
  const { units } = await listAllUnits({}, { signal })
  return new Map(units.map((unit) => [unit.id, unit.name || unit.code]))
}

export function purchaseExports({ source, loadOrderItems, receipts, quality }) {
  function action(withReceipts) {
    const inspections = withReceipts && quality
    return {
      key: withReceipts ? 'purchase-arrivals' : 'purchase-lines',
      label: withReceipts ? '导出采购到货对账表' : '导出采购明细',
      source,
      note: withReceipts
        ? '按采购单号和行号逐批核对到货量和入库结果。采购数量只统计一次，收货行号为本表内顺序。'
        : '',
      load: async (signal, report) => {
        const orders = await source({ signal })
        const units = await loadUnits(signal)
        const sheets = purchaseSheets({
          receipts: withReceipts,
          quality: inspections,
        })
        const details = await collectDetails(
          orders,
          async (order, signal) => {
            const items = (await loadOrderItems(order, { signal })).map(
              (item) => ({
                ...item,
                unit_name_snapshot:
                  item.unit_name_snapshot || units.get(item.unit_id),
              })
            )
            let arrivals = []
            if (withReceipts) {
              const params = { purchase_order_id: order.id }
              const result = await listAllPurchaseReceipts(params, { signal })
              arrivals = result.purchase_receipts
              if (inspections) {
                const { quality_inspections: checks } =
                  await listAllQualityInspections(
                    {
                      ...params,
                      inspection_type: 'INCOMING',
                      include_superseded: false,
                    },
                    { signal }
                  )
                const byID = new Map(
                  arrivals.map((row) => [row.id, { ...row, inspections: [] }])
                )
                for (const check of checks) {
                  const receipt = byID.get(check.purchase_receipt_id)
                  checkSource(receipt)
                  receipt.inspections.push(check)
                }
                arrivals = [...byID.values()]
              }
            }
            return { items, arrivals }
          },
          signal,
          report
        )
        details.forEach(({ items, arrivals }, index) =>
          appendPurchase(sheets, orders[index], items, arrivals)
        )
        return sheets
      },
    }
  }
  return [action(false), ...(receipts ? [action(true)] : [])]
}

export function manufacturingExports({
  source,
  production = false,
  loadOrderItems,
  facts,
  wip = false,
}) {
  function action(related) {
    const withFacts = related && facts
    const withWip = related && wip
    return {
      key: related ? 'order-trace' : 'order-lines',
      label: production
        ? related
          ? '导出生产跟踪表'
          : '导出生产明细'
        : related
          ? '导出委外收发表'
          : '导出加工明细',
      source,
      note: !related
        ? ''
        : production
          ? '按生产单号和行号核对计划与有权查阅的执行记录。工序进度不代表库存入账。'
          : '按委外单号和行号核对分批发料与回货。统计实际数量时只计已过账记录。',
      load: async (signal, report) => {
        const orders = await source({ signal })
        const sheets = manufacturingSheets({
          production,
          facts: withFacts,
          wip: withWip,
        })
        const units = withFacts ? await loadUnits(signal) : new Map()
        const context = {
          production,
          units,
          factLabel: factTypeLabel,
          statusLabel: (status) =>
            STATUS_OPTIONS.find((item) => item.value === status)?.label,
        }
        const details = await collectDetails(
          orders,
          async (order, signal) => {
            const params = {
              source_type: production
                ? 'PRODUCTION_ORDER'
                : 'OUTSOURCING_ORDER',
              source_id: order.id,
            }
            const options = { signal }
            const detail = {}
            if (production) {
              const aggregate = await getProductionOrder(order.id, options)
              checkSource(aggregate.order.version === order.version)
              detail.items = aggregate.items
              if (
                withWip &&
                [
                  PRODUCTION_ORDER_STATUS.RELEASED,
                  PRODUCTION_ORDER_STATUS.CLOSED,
                ].includes(order.status)
              ) {
                detail.wip = await getProductionWip(order.id, options)
                checkSource(
                  detail.wip.productionOrder.version === order.version
                )
              }
            } else {
              detail.items = await loadOrderItems(order, options)
            }
            if (withFacts) {
              detail.facts = production
                ? (await listAllProductionFacts(params, options))
                    .production_facts
                : (await listAllOutsourcingFacts(params, options))
                    .outsourcing_facts
            }
            return detail
          },
          signal,
          report
        )
        details.forEach((detail, index) =>
          appendManufacturing(sheets, orders[index], detail, context)
        )
        return sheets
      },
    }
  }
  return [action(false), ...(facts || wip ? [action(true)] : [])]
}
