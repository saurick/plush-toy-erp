import { readVisualizationRows } from './devVisualization.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE, DEV_BUSINESS_RULES_ROUTE, DEV_INTEGRATION_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE, DEV_TASK_HANDLING_ROUTE, DEV_VISUALIZATION_ROUTE,
} from './devRoutes.mjs'

export const decisionURL = `${DEV_BUSINESS_RULES_ROUTE}?view=decisions`
export const receiptDecisionURL = `${decisionURL}&decision=fact.purchase_receipt`
export const receiptStateURL = `${DEV_BUSINESS_RULES_ROUTE}?view=states&flow=fact.purchase_receipt`
export const guideURL = `${DEV_VISUALIZATION_ROUTE}?view=modeling`
export const receiptFlowURL = `${DEV_TASK_HANDLING_ROUTE}?view=flow&stage=material_inbound`

const destinations = {
  bpmn: ['查看采购交接图', receiptFlowURL],
  dmn: ['查看决策规则', decisionURL],
  state: ['查看入库状态', receiptStateURL],
  access: ['核对有效权限', `${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?tab=menu&target=warehouse`],
  data: ['查看数据血缘', `${DEV_INTEGRATION_ROUTE}?view=architecture&architecture=lineage&chain=purchase_to_inventory`],
  fact: ['核对采购证据', `${DEV_BUSINESS_CHAIN_AUDIT_ROUTE}?chain=purchase_to_inventory`],
}

// 按登记表逐项校验，缺项时不从行号或相似字样推断结果。
export function registeredRows(source, heading, identity, width, keys) {
  const remaining = new Set(keys)
  const rows = []
  for (const cells of readVisualizationRows(source, heading)) {
    const match = identity.exec(cells[0])
    if (!match || cells.length !== width || cells.some((cell) => !cell) || !remaining.delete(match[1])) return []
    rows.push([match[1], match[2], ...cells.slice(1)])
  }
  return remaining.size === 0 ? rows : []
}

export function readModelingGuide(source) {
  return registeredRows(source, '建模分工 / Modeling Responsibilities', /^<a id="model-([a-z]+)"><\/a>([^<]+)$/u, 5, Object.keys(destinations))
    .map(([value, label, question, use, basis, limit]) => {
      const [action, to] = destinations[value]
      return { value, label, question, use, basis, limit, action, destination: to }
    })
}
