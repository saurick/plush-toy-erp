import { readVisualizationRows } from './devVisualization.mjs'
import { DEV_BUSINESS_RULES_ROUTE, DEV_TASK_HANDLING_ROUTE, DEV_VISUALIZATION_ROUTE } from './devRoutes.mjs'

export const decisionURL = `${DEV_BUSINESS_RULES_ROUTE}?view=decisions`
export const receiptDecisionURL = `${decisionURL}&decision=fact.purchase_receipt`
export const receiptStateURL = `${DEV_BUSINESS_RULES_ROUTE}?view=states&flow=fact.purchase_receipt`
export const guideURL = `${DEV_VISUALIZATION_ROUTE}?view=modeling`
export const receiptFlowURL = `${DEV_TASK_HANDLING_ROUTE}?view=flow&stage=material_inbound`

const modelingTopics = ['bpmn', 'dmn', 'state', 'access', 'data', 'fact']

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
  return registeredRows(source, '建模分工 / Modeling Responsibilities', /^<a id="model-([a-z]+)"><\/a>([^<]+)$/u, 6, modelingTopics)
    .map(([value, label, method, question, use, basis, limit]) => ({ value, label, method, question, use, basis, limit }))
}
