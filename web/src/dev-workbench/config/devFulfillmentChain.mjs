import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { buildFulfillmentOverview, getFulfillmentStageContext } from './devFulfillmentPresentation.mjs'

const flow = catalog.fulfillment_flow
const phases = buildFulfillmentOverview(flow)
const main = phases.filter((phase) => phase.key !== 'unclassified').flatMap((phase) => phase.stages)

export function buildFulfillmentChain() {
  return {
    phases: phases.map((phase) => ({ ...phase, entries: [...phase.stages, ...phase.branches].sort((a, b) => a.number - b.number) })),
    readingEdges: main.slice(1).map((entry, index) => ({ from: main[index].step.stage, to: entry.step.stage })),
    conditionalEdges: phases.flatMap((phase) => phase.branches.map(({ step }) => ({ from: getFulfillmentStageContext(flow, step.stage).related[0].step.stage, to: step.stage }))),
    independent: catalog.exception_guides.filter((item) => !item.entry_stages.length),
  }
}

// 纸张净宽不随查看器缩放变化。六列阶段保留 130px 卡宽，整行还须容纳跨段留白。
export const fulfillmentWideWidth = 966
export const fulfillmentSingleRowWidth = 2340

// 同阶段约定分支与其来源共用一个位置，顺序编号始终沿用目录。
export function fulfillmentPositions(model) {
  const slots = new Map()
  for (const phase of model.phases) {
    phase.stages.forEach(({ step }, index) => slots.set(step.stage, index + 1))
  }
  for (const { from, to } of model.conditionalEdges) slots.set(to, slots.get(from))
  return slots
}

export function fulfillmentConnections(model) {
  const labels = { main: '阅读顺序', condition: '按约定办理' }
  const names = new Map(flow.map((step) => [step.stage, step.label]))
  const edge = ({ from, to }, kind) => ({
    from,
    to,
    kind,
    key: kind === 'main' ? `${from}:${to}` : `conditional:${to}`,
    label: labels[kind],
    accessibleLabel: `${names.get(from)} → ${names.get(to)} · ${labels[kind]}`,
  })
  return {
    scope: 'fulfillment',
    // Reserve room for the stage titles and roles before placing the legend alongside.
    minPlotWidth: 990,
    labels,
    nodes: flow.map((step) => ({ key: step.stage, label: step.label })),
    edges: [
      ...model.readingEdges.map((item) => edge(item, 'main')),
      ...model.conditionalEdges.map((item) => edge(item, 'condition')),
    ],
  }
}

const point = (box) => ({
  ...box,
  cx: box.x + box.width / 2,
  cy: box.y + box.height / 2,
  right: box.x + box.width,
  bottom: box.y + box.height,
})

// 横排主线跨阶段直通，纵排换段时利用段间通道，窄栏在标题外侧回接。
export function buildFulfillmentChainWires(connections, { width, height, stages, vertical }) {
  const paths = []
  if (!width || !height) return { paths }
  for (const edge of connections.edges) {
    if (!stages[edge.from] || !stages[edge.to]) continue
    const a = point(stages[edge.from])
    const b = point(stages[edge.to])
    let d
    if (Math.abs(a.cy - b.cy) <= 1 && b.x > a.right) {
      d = `M ${a.right} ${a.cy} H ${b.x - 3}`
    } else if (Math.abs(a.cx - b.cx) <= 1 && b.y > a.bottom && a.phase === b.phase) {
      d = `M ${a.cx} ${a.bottom} V ${b.y - 3}`
    } else if (!vertical) {
      d = `M ${a.cx} ${a.bottom} V ${b.y - 25} H ${b.cx} V ${b.y - 3}`
    } else if (b.x > a.right && b.y < a.y) {
      d = `M ${a.right} ${a.cy} H ${b.x - 18} V ${b.cy} H ${b.x - 3}`
    } else {
      d = `M ${a.cx} ${a.bottom} V ${a.bottom + 9} H ${b.right + 9} V ${b.cy} H ${b.right + 3}`
    }
    paths.push({ ...edge, d })
  }
  return { paths }
}
