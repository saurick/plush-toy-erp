import { visibleRun } from '../../common/components/diagram/diagramRouting.mjs'
import { DEV_DELIVERY_ROUTE, DEV_DRILL_RECOVERY_ROUTE, DEV_QUALITY_ROUTE } from './devRoutes.mjs'

export const DEFAULT_TOPOLOGY_COLUMNS = 4

// 顺序同时决定横排和竖排的网格位置。状态和详情留在对应页面。
export const checkTopologies = {
  [DEV_DELIVERY_ROUTE]: {
    columns: DEFAULT_TOPOLOGY_COLUMNS,
    nodes: ['workspace', 'candidate', 'deployment', 'config', 'recovery', 'tests', 'migration'],
    edges: [
      ['workspace', 'candidate', '比对', 'external'],
      ['candidate', 'deployment', '查阅', 'external'],
      ['candidate', 'tests', '比对', 'external'],
      ['config', 'migration', '核对', 'app'],
      ['tests', 'migration', '查阅', 'app'],
      ['tests', 'recovery', '查阅', 'app'],
    ],
  },
  [DEV_DRILL_RECOVERY_ROUTE]: {
    columns: 3,
    // 第二排从右向左读，补证直接回到目标核验。
    nodes: ['access', 'backup', 'restore', 'receipt', 'reconcile'],
    edges: [
      ['access', 'backup', '配套', 'external'],
      ['backup', 'restore', '还原', 'external'],
      ['restore', 'reconcile', '对账', 'external'],
      ['reconcile', 'receipt', '查证', 'external'],
      ['receipt', 'access', '补证', 'muted'],
    ],
  },
  [DEV_QUALITY_ROUTE]: {
    columns: 3,
    nodes: ['risk', 'business', 'chain', 'local', 'code'],
    edges: [
      ['risk', 'business', '选测', 'external'],
      ['business', 'chain', '查验', 'external'],
      ['risk', 'local', '排查', 'admin'],
      ['local', 'code', '查阅', 'admin'],
    ],
  },
}

export function topologyWire(a, b, vertical) {
  const dx = Math.sign(b.x - a.x)
  const dy = Math.sign(b.y - a.y)
  const diagonal = dx && dy
  const sidePort = diagonal ? vertical : !dy
  const x = a.x + a.w / 2 + dx * (sidePort ? a.w / 2 : 28)
  const y = a.y + a.h / 2 + dy * (sidePort ? 22 : a.h / 2)
  const endX = b.x + b.w / 2 - dx * (sidePort ? b.w / 2 : 28)
  const endY = b.y + b.h / 2 - dy * (sidePort ? 22 : b.h / 2)
  const midX = (x + endX) / 2
  const midY = (y + endY) / 2
  const run = { start: { x, y }, end: { x: endX, y: endY } }
  let path = `M${x} ${y} L${endX} ${endY}`
  if (diagonal && vertical) {
    path = `M${x} ${y} H${midX} V${endY} H${endX}`
    run.start.x = run.end.x = midX
  } else if (diagonal) {
    path = `M${x} ${y} V${midY} H${endX} V${endY}`
    run.start.y = run.end.y = midY
  }
  const caption = visibleRun(run, 0, diagonal ? 0 : 8)
  return { path, caption, endX, endY, angle: sidePort ? (dx < 0 ? 180 : 0) : dy * 90 }
}
