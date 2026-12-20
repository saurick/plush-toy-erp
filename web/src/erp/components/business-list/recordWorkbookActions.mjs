import {
  listAllSalesOrderItems,
  listAllUnits,
  listAllWarehouses,
} from '../../api/masterDataOrderApi.mjs'
import { collectDetails } from '../../utils/detailWorkbook.mjs'
import { loadReferenceIDs } from '../../utils/remoteReferences.mjs'
import {
  checkSource,
  receiptLines,
  shipmentLines,
} from '../../utils/operationWorkbooks.mjs'
import { shipmentStatusText } from '../shipments/shipmentColumns.jsx'

function names(records) {
  return new Map(
    records.map((row) => [
      row.id,
      [row.code, row.name].filter(Boolean).join(' · '),
    ])
  )
}
export function receiptExport(source, readMaterials, readOrder) {
  return {
    key: 'receipt-lines',
    label: '导出入库明细',
    source,
    load: async (signal) => {
      const rows = await source({ signal })
      const ids = rows.flatMap((row) =>
        row.items.map((item) => item.material_id)
      )
      const [materials, units, warehouses] = await Promise.all([
        readMaterials
          ? loadReferenceIDs('materials', ids, { signal })
          : { materials: [] },
        listAllUnits({}, { signal }),
        listAllWarehouses({}, { signal }),
      ])
      return receiptLines(rows, {
        readOrder,
        materials: names(materials.materials),
        units: names(units.units),
        warehouses: names(warehouses.warehouses),
      })
    },
  }
}

export function shipmentExport(source, readProducts, readOrders) {
  return {
    key: 'shipment-lines',
    label: '导出出货明细',
    source,
    load: async (signal, report) => {
      const rows = await source({ signal })
      const opts = { signal }
      const [products, units] = await Promise.all([
        readProducts
          ? loadReferenceIDs(
              'products',
              rows.flatMap((row) => row.items.map((item) => item.product_id)),
              opts
            )
          : { products: [] },
        listAllUnits({}, opts),
      ])
      const sources = readOrders ? new Map() : null
      if (sources) {
        const ids = [
          ...new Set(rows.map((row) => row.sales_order_id).filter(Boolean)),
        ]
        const { sales_orders: orders } = await loadReferenceIDs(
          'sales_orders',
          ids,
          opts
        )
        checkSource(orders.length === ids.length)
        if (orders.length) {
          const details = await collectDetails(
            orders,
            async (order, signal) => {
              const { sales_order_items: items } = await listAllSalesOrderItems(
                { sales_order_id: order.id, expected_version: order.version },
                { signal }
              )
              checkSource(items.every((line) => line.sales_order_id === order.id))
              return { items }
            },
            signal,
            report
          )
          orders.forEach((order, index) => {
            sources.set(order.id, {
              no: order.order_no,
              lines: new Map(details[index].items.map((line) => [line.id, line])),
            })
          })
        }
      }
      return shipmentLines(rows, {
        products: names(products.products),
        units: names(units.units),
        sources,
        shipmentStatus: shipmentStatusText,
      })
    },
  }
}
