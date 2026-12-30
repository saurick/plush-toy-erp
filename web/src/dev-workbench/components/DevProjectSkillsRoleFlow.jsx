import React, { useMemo, useState } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionPath, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import { roleFlow, roleFlowBrains, roleFlowModes } from '../config/devProjectSkillsRoles.mjs'
import { ReadingSwitch } from './WorkbenchReadingViews.jsx'

const HALF_WIDTH = 104
const HALF_HEIGHT = 32

function lanesFor(brain) {
  return brain === 'Neon'
    ? [['Neon', '主力主脑'], ['Helium', '取证与验证'], ['Codex (Astra)', '本机主力']]
    : [['Carbon', '最强大脑'], ['Neon / Helium', '内部梯队'], ['Codex (Astra)', '本机主力']]
}

function layoutHorizontal(brain, local) {
  const neon = brain === 'Neon'
  const width = 1040
  const height = 416
  const left = 224
  const middle = 560
  const right = 896
  const y = [56, 168, 308]
  const bottom = local ? 234 : 378
  const back = local ? (neon ? 204 : left) : middle
  return {
    direction: 'LR',
    width,
    height,
    lanes: lanesFor(brain).map(([name, label], index) => ({
      name,
      label,
      x: 1,
      y: y[index] - 48,
      width: width - 2,
      height: 96,
      headerWidth: 108,
      headerHeight: 94,
      titleX: 55,
      titleY: y[index] - 6,
      subX: 55,
      subY: y[index] + 14,
      inactiveX: middle,
      inactiveY: y[index] + 4,
      disabled: local && index === 2,
    })),
    positions: {
      plan: [left, y[0]],
      prepare: [left, y[1]],
      local: [left, y[1]],
      audit: [left, y[2]],
      judge: [middle, y[0]],
      code: [middle, y[2]],
      verify: [right, y[1]],
      review: [right, y[0]],
    },
    paths: {
      plan: local && neon
        ? [`M${left + 20} ${y[0] + HALF_HEIGHT} V${y[1]} H${right - HALF_WIDTH}`, middle, y[1] - 12]
        : [`M${left} ${y[0] + HALF_HEIGHT} V${y[1] - HALF_HEIGHT}`, left + 10, 116, 'start'],
      prepare: [`M${left} ${y[1] + HALF_HEIGHT} V${y[2] - HALF_HEIGHT}`, left - 10, 242, 'end'],
      local: [`M${left + HALF_WIDTH} ${y[1]} H${right - HALF_WIDTH}`, middle, y[1] - 12],
      audit: [`M${left + HALF_WIDTH} ${y[2]} H${middle - HALF_WIDTH}`, (left + middle) / 2, y[2] - 12],
      conflict: [`M${left + HALF_WIDTH - 16} ${y[2] - HALF_HEIGHT} V236 H${middle - 20} V${y[0] + HALF_HEIGHT}`, middle - 32, 172, 'end'],
      judge: [`M${middle + 20} ${y[0] + HALF_HEIGHT} V${y[2] - HALF_HEIGHT}`, middle + 32, 172, 'start'],
      code: [`M${middle + HALF_WIDTH} ${y[2]} H${right} V${y[1] + HALF_HEIGHT}`, (middle + HALF_WIDTH + right) / 2, y[2] - 12],
      verify: [`M${right} ${y[1] - HALF_HEIGHT} V${y[0] + HALF_HEIGHT}`, right - 10, 116, 'end'],
      review: [
        `M${right + HALF_WIDTH} ${y[0]} H${width - 14} V${bottom} H${back} V${local ? (neon ? y[0] + HALF_HEIGHT : y[1] + HALF_HEIGHT) : y[2] + HALF_HEIGHT}`,
        (right + back) / 2,
        local ? 250 : 398,
      ],
    },
  }
}

function layoutVertical(brain, local) {
  const neon = brain === 'Neon'
  const width = 804
  const height = local ? 368 : 528
  const laneHeight = local ? 344 : 468
  const cols = [130, 378, 626]
  const rows = local ? [116, 296] : [116, 276, 428]
  return {
    direction: 'TB',
    width,
    height,
    lanes: lanesFor(brain).map(([name, label], index) => {
      const x = 12 + index * 248
      return {
        name,
        label,
        x,
        y: 8,
        width: 236,
        height: laneHeight,
        headerWidth: 234,
        headerHeight: 46,
        titleX: x + 118,
        titleY: 27,
        subX: x + 118,
        subY: 45,
        inactiveX: x + 118,
        inactiveY: 210,
        disabled: local && index === 2,
      }
    }),
    positions: local
      ? (neon
        ? { plan: [cols[0], rows[0]], verify: [cols[1], rows[0]], review: [cols[0], rows[1]] }
        : { plan: [cols[0], rows[0]], local: [cols[1], rows[0]], verify: [cols[1], rows[1]], review: [cols[0], rows[1]] })
      : {
          plan: [cols[0], rows[0]],
          prepare: [cols[1], rows[0]],
          audit: [cols[2], rows[0]],
          judge: [cols[0], rows[1]],
          code: [cols[2], rows[1]],
          review: [cols[0], rows[2]],
          verify: [cols[1], rows[2]],
        },
    paths: local
      ? (neon
        ? {
            plan: [`M${cols[0] + HALF_WIDTH} ${rows[0]} H${cols[1] - HALF_WIDTH}`, (cols[0] + cols[1]) / 2, 74],
            verify: [`M${cols[1]} ${rows[0] + HALF_HEIGHT} V${rows[1]} H${cols[0] + HALF_WIDTH}`, 306, rows[1] - 12],
            review: [`M${cols[0]} ${rows[1] - HALF_HEIGHT} V${rows[0] + HALF_HEIGHT}`, cols[0] + 10, 210, 'start'],
          }
        : {
            plan: [`M${cols[0] + HALF_WIDTH} ${rows[0]} H${cols[1] - HALF_WIDTH}`, (cols[0] + cols[1]) / 2, 74],
            local: [`M${cols[1] + 20} ${rows[0] + HALF_HEIGHT} V${rows[1] - HALF_HEIGHT}`, cols[1] + 30, 210, 'start'],
            verify: [`M${cols[1] - HALF_WIDTH} ${rows[1]} H${cols[0] + HALF_WIDTH}`, (cols[0] + cols[1]) / 2, rows[1] + 46],
            review: [`M${cols[0]} ${rows[1] - HALF_HEIGHT} V206 H${cols[1] - 34} V${rows[0] + HALF_HEIGHT}`, 236, 194],
          })
      : {
          plan: [`M${cols[0] + HALF_WIDTH} ${rows[0]} H${cols[1] - HALF_WIDTH}`, (cols[0] + cols[1]) / 2, 74],
          prepare: [`M${cols[1] + HALF_WIDTH} ${rows[0]} H${cols[2] - HALF_WIDTH}`, (cols[1] + cols[2]) / 2, 74],
          audit: [`M${cols[2]} ${rows[0] + HALF_HEIGHT} V${rows[1] - HALF_HEIGHT}`, cols[2] + 10, 200, 'start'],
          conflict: [`M${cols[2] - 36} ${rows[0] + HALF_HEIGHT} V204 H${cols[0]} V${rows[1] - HALF_HEIGHT}`, cols[1], 192],
          judge: [`M${cols[0] + HALF_WIDTH} ${rows[1]} H${cols[2] - HALF_WIDTH}`, cols[1], rows[1] - 12],
          code: [`M${cols[2]} ${rows[1] + HALF_HEIGHT} V${rows[2]} H${cols[1] + HALF_WIDTH}`, 554, rows[2] - 12],
          verify: [`M${cols[1] - HALF_WIDTH} ${rows[2]} H${cols[0] + HALF_WIDTH}`, (cols[0] + cols[1]) / 2, rows[2] - 42],
          review: [`M${cols[0]} ${rows[2] + HALF_HEIGHT} V494 H774 V${rows[1]} H${cols[2] + HALF_WIDTH}`, 452, 514],
        },
  }
}

function Stage({ node, x, y, selected, onSelect }) {
  const active = node.id === selected
  const pick = () => onSelect(node.id)
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${node.title}，${node.hint}`}
      aria-pressed={active}
      data-graph-node={node.id}
      className="erp-role-flow__stage"
      transform={`translate(${x} ${y})`}
      onClick={pick}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        pick()
      }}
    >
      <title>{`${node.title} · ${node.hint}`}</title>
      <rect x={-HALF_WIDTH} y={-HALF_HEIGHT} width={HALF_WIDTH * 2} height={HALF_HEIGHT * 2} rx="8" />
      <text className="erp-role-flow__stage-title" y="-6">{node.title}</text>
      <text className="erp-role-flow__stage-hint" y="14">{node.hint}</text>
    </g>
  )
}

function RoleSwimlanes({ diagram, nodes, edges, selected, onSelect }) {
  const { width, height, lanes, positions, paths, direction } = diagram
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label="三泳道协作与交叉审计闭环"
      data-flow-direction={direction}
      className="erp-role-flow__map"
    >
      {lanes.map((lane) => (
        <g key={lane.name} data-lane={lane.name} data-inactive={lane.disabled}>
          <rect className="erp-role-flow__lane-frame" x={lane.x} y={lane.y} width={lane.width} height={lane.height} rx="8" />
          <rect className="erp-role-flow__lane-header" x={lane.x + 1} y={lane.y + 1} width={lane.headerWidth} height={lane.headerHeight} rx="7" />
          <text className="erp-role-flow__lane-title" x={lane.titleX} y={lane.titleY}>{lane.name}</text>
          <text className="erp-role-flow__lane-sub" x={lane.subX} y={lane.subY}>{lane.label}</text>
          {lane.disabled && (
            <text className="erp-role-flow__lane-inactive" x={lane.inactiveX} y={lane.inactiveY}>本路线不调用 Codex</text>
          )}
        </g>
      ))}
      {edges.map((edge) => {
        const [d, x, top, anchor = 'middle'] = paths[edge.to === 'judge' ? 'conflict' : edge.from]
        const active = edge.from === selected || edge.to === selected
        return (
          <ConnectionTarget
            key={edge.key}
            edgeKey={edge.key}
            data-from={edge.from}
            data-to={edge.to}
            data-active={active}
            onActivate={() => onSelect(edge.to)}
          >
            <ConnectionPath edge={edge} d={d} strokeWidth={active ? 2.4 : 1.7} />
            <text className="erp-role-flow__edge-label" x={x} y={top} textAnchor={anchor}>{edge.label}</text>
          </ConnectionTarget>
        )
      })}
      {nodes.map((node) => {
        const [x, y] = positions[node.id]
        return <Stage key={node.id} node={node} x={x} y={y} selected={selected} onSelect={onSelect} />
      })}
    </svg>
  )
}

export default function DevProjectSkillsRoleFlow() {
  const [brain, setBrain] = useState(roleFlowBrains[0].value)
  const [mode, setMode] = useState(roleFlowModes[0].value)
  const [selected, select] = useState('plan')
  const flow = useMemo(() => roleFlow(mode, brain), [mode, brain])
  const edges = useMemo(() => flow.edges.map(([from, to, label, kind = 'main']) => ({
    key: `${from}->${to}`,
    from,
    to,
    label,
    kind,
  })), [flow.edges])
  const legend = useMemo(() => ({
    notation: 'flowchart',
    nodes: flow.nodes.map((node) => ({ key: node.id, label: node.title })),
    edges,
  }), [flow.nodes, edges])
  const layouts = useMemo(() => ({
    LR: layoutHorizontal(brain, mode === 'local'),
    TB: layoutVertical(brain, mode === 'local'),
  }), [brain, mode])
  const current = flow.nodes.find((node) => node.id === selected) ?? flow.nodes[0]
  const modeLabel = roleFlowModes.find((item) => item.value === mode)?.label ?? ''
  const title = 'Gemini 起手协作流程'
  const counts = `3 条泳道 · ${flow.nodes.length} 个阶段 · ${edges.length} 条交接`
  return (
    <div className="erp-role-flow" role="figure" aria-label={title}>
      <div className="erp-role-flow__controls" data-diagram-controls="">
        <div className="erp-role-flow__switches">
          <ReadingSwitch
            label="起手主脑"
            options={roleFlowBrains}
            value={brain}
            onChange={(value) => { setBrain(value); select('plan') }}
          />
          <span className="erp-role-flow__divider" aria-hidden="true" />
          <ReadingSwitch
            label="协作路线"
            options={roleFlowModes}
            value={mode}
            onChange={(value) => { setMode(value); select('plan') }}
          />
        </div>
        <span>路线演示 · 不更改本机调用设置</span>
      </div>
      <DiagramViewer
        renderer={WorkbenchDiagramCanvas}
        notation="flowchart"
        title={title}
        heading={{ title: `${brain} 起手 · ${modeLabel}`, counts }}
        layout="inline-swimlanes"
        layoutSizes={layouts}
        connectionLegend={legend}
        connectionScope={`agent-role-flow-${brain}-${mode}`}
      >
        {(direction) => (
          <RoleSwimlanes
            diagram={layouts[direction]}
            nodes={flow.nodes}
            edges={edges}
            selected={selected}
            onSelect={select}
          />
        )}
      </DiagramViewer>
      <section className="erp-role-flow__gate" aria-label="当前阶段门禁" aria-live="polite" aria-atomic="true">
        <h3>{current.title}</h3>
        <dl>
          <div><dt>执行模型</dt><dd>{current.model}</dd></div>
          <div><dt>准入条件</dt><dd>{current.entry}</dd></div>
          <div><dt>熔断红线</dt><dd>{current.stop}</dd></div>
          <div><dt>输出交接物</dt><dd>{current.output}</dd></div>
        </dl>
      </section>
    </div>
  )
}
