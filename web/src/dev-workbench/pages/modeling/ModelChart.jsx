import { useMemo } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionPath, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from '../../components/WorkbenchDiagramCanvas.jsx'

// 以全角字宽计算可用空间。计数、空格和 RPC 名称不占用整格。
const short = (label, length) => {
  let used = 0
  let prefix = ''
  for (const char of label) {
    used += char === ' ' ? 0.3 : char.codePointAt(0) <= 0xff ? 0.62 : 1
    if (used > length) return `${prefix.trimEnd()}…`
    if (used <= length - 1) prefix += char
  }
  return label
}

function ChartCanvas({ graph, layout, active, select }) {
  const { width, height, boxes, paths, bands } = layout
  return (
    <svg
      role="group"
      aria-label={graph.title}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="erp-model-plot"
    >
      {bands?.map((b) => (
        <g key={b.label} className="erp-model-band">
          <rect x={b.x} y={b.y} width={b.width} height={b.height} rx="8" />
          <text x={b.x + 10} y={b.y + 24} fontWeight="600">
            {b.label}
          </text>
        </g>
      ))}
      {graph.edges.map((e, i) => (
        <ConnectionTarget key={e.key} edgeKey={e.key} onActivate={() => select(e.item || e.to)}>
          <ConnectionPath edge={e} d={paths[i]} />
        </ConnectionTarget>
      ))}
      {graph.nodes.map((n, i) => {
        const [x, y, w, h] = boxes[i]
        const center = n.key === 'center'
        const chosen = n.key === active
        const label = [n.label, n.sub].filter(Boolean).join(' · ')
        const click = () => select(n.key)
        const titleLength = bands ? (w - 24) / 14 : Math.floor((w - 20) / (center ? 16 : 14))
        const title = short(n.label, titleLength)
        // 按实际字宽给约定条件留出第二行，只有放不下的环节名称才换行。
        const wrapStage = bands && title !== n.label
        const splitAt = wrapStage ? Math.ceil(n.label.length / 2) : titleLength
        const parts =
          wrapStage || (center && n.label.length > titleLength)
            ? [n.label.slice(0, splitAt), short(n.label.slice(splitAt), titleLength)]
            : [title]
        return (
          <g
            key={n.key}
            transform={`translate(${x} ${y})`}
            role="button"
            tabIndex={0}
            aria-label={n.label}
            aria-pressed={chosen}
            data-graph-node={n.key}
            data-map-node={n.key}
            data-tone={n.tone}
            data-change={n.key === 'before' ? 'removed' : undefined}
            className="erp-model-plot-item"
            onClick={click}
            onKeyDown={(e) => {
              if (['Enter', ' '].includes(e.key)) {
                e.preventDefault()
                if (!e.repeat) click()
              }
            }}
          >
            <title>{label}</title>
            <rect width={w} height={h} rx="9" />
            <g
              textAnchor={center ? 'middle' : 'start'}
              transform={`translate(${center ? w / 2 : 12} ${h / 2})`}
            >
              {parts.map((p, j) => (
                <text
                  key={j}
                  y={wrapStage ? -5 + j * 20 : -6 - (parts.length - 1) * 10 + j * 20}
                  className="erp-model-plot-title"
                  fontSize={center ? 16 : 14}
                >
                  {p}
                </text>
              ))}
              {!wrapStage && (
                <text y={15 + (parts.length - 1) * 10} fontSize="13">
                  {short(n.sub || '', (w - 24) / 13)}
                </text>
              )}
            </g>
          </g>
        )
      })}
    </svg>
  )
}

export function ModelChart({ graph, active, select, kind = 'overview' }) {
  const sizes = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(graph.layouts).map(([k, g]) => [k, { width: g.width, height: g.height }])
      ),
    [graph]
  )
  return (
    <div className="erp-model-chart" data-chart={kind}>
      <DiagramViewer
        key={graph.id}
        notation={graph.notation || 'dependency'}
        renderer={WorkbenchDiagramCanvas}
        title={graph.title}
        layout="relations"
        layoutSizes={sizes}
        connectionLegend={graph}
        connectionScope={graph.id}
      >
        {(direction) => (
          <ChartCanvas graph={graph} active={active} select={select} layout={graph.layouts[direction]} />
        )}
      </DiagramViewer>
    </div>
  )
}

// 七个维度均为当前动作的核对依据，连线不表示办理顺序。
export function starGraph(node, items) {
  const edges = items.slice(0, -1).map((n) => {
    const input = n.key === 'input'
    return {
      key: `to-${n.key}`,
      from: input ? n.key : 'center',
      to: input ? 'center' : n.key,
      item: n.key,
      kind: 'association',
      label: n.label,
      accessibleLabel: `${node.label} 与 ${n.label}`,
    }
  })
  const LR = {
    width: 862,
    height: 340,
    boxes: [
      [165, 16, 210, 58],
      [487, 16, 210, 58],
      [8, 137, 204, 66],
      [650, 137, 204, 66],
      [46, 266, 210, 58],
      [326, 266, 210, 58],
      [606, 266, 210, 58],
      [286, 130, 290, 80],
    ],
    paths: [
      'M376 130V100H270V74',
      'M486 130V100H592V74',
      'M212 170H286',
      'M576 170H650',
      'M356 210V238H151V266',
      'M431 210V266',
      'M506 210V238H711V266',
    ],
  }
  const TB = {
    width: 520,
    height: 480,
    boxes: [
      [15, 103, 207, 56],
      [298, 103, 207, 56],
      [152, 4, 216, 56],
      [152, 419, 216, 56],
      [15, 321, 158, 56],
      [181, 321, 158, 56],
      [347, 321, 158, 56],
      [117, 200, 286, 80],
    ],
    paths: [
      'M171 200V159',
      'M349 200V159',
      'M260 60V200',
      'M403 240H514V447H368',
      'M153 280V300H94V321',
      'M260 280V321',
      'M368 280V300H426V321',
    ],
  }
  return {
    id: `node-dossier:${node.id}`,
    title: `${node.label} · 契约关联`,
    notation: 'association',
    nodes: items,
    edges,
    layouts: { LR, TB },
  }
}

export function sequenceGraph(id, title, nodes, nodeWidth = 179) {
  const edges = nodes.slice(1).map((to, i) => ({
    key: to.key,
    from: nodes[i].key,
    to: to.key,
    kind: 'main',
    label: `${nodes[i].label} → ${to.label}`,
  }))
  // 只有相邻节点之间留连线距离。画布两端按相同外边距计算。
  const gaps = edges.length
  const TB = {
    width: 360 + 2 * 12,
    height: gaps * 84 + 58 + 2 * 6,
    boxes: nodes.map((_, i) => [12, i * 84 + 6, 360, 58]),
    paths: edges.map((_, i) => `M192 ${i * 84 + 64}v26`),
  }
  const step = nodeWidth + 33
  const LR = {
    width: gaps * step + nodeWidth + 2 * 8,
    height: 64 + 2 * 8,
    boxes: nodes.map((_, i) => [i * step + 8, 8, nodeWidth, 64]),
    paths: edges.map((_, i) => `M${i * step + nodeWidth + 8} 40h33`),
  }
  return { id, title, nodes, edges, layouts: { LR, TB } }
}
