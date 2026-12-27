import { createContext, useContext, useId, useLayoutEffect, useRef } from 'react'
import { ConnectionTarget } from '../../../common/components/diagram/DiagramConnections.jsx'
import DiagramCaption from '../../../common/components/diagram/DiagramCaption.jsx'
import { CONNECTIONS, CONNECTION_TONES, LINEAGE_LINKS } from '../../../common/components/diagram/diagramConnections.mjs'
import { straightRuns, visibleRun } from '../../../common/components/diagram/diagramRouting.mjs'
import { Gateway } from './BpmnLegend.jsx'

export const isLineageLink = (rule) => Object.hasOwn(LINEAGE_LINKS, rule.key)

const readOnly = {}
const Interaction = createContext(readOnly)

function selectionProps(label, selected, onSelect, onKeyDown) {
  if (!onSelect) return {}
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    'aria-pressed': selected,
    onClick: onSelect,
    onKeyDown: (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return onKeyDown?.(event)
      event.preventDefault()
      if (!event.repeat) onSelect()
    },
  }
}

function Endpoint({ x, y, label, terminal, width = 96 }) {
  const { node, onNode, path, onKeyDown } = useContext(Interaction)
  const highlighted = path ? [path.from, path.to].includes(label) : node === label
  return (
    <g
      data-endpoint={label}
      data-highlighted={highlighted || undefined}
      transform={`translate(${x} ${y})`}
      {...selectionProps(label, highlighted, onNode && (() => onNode(label)), onKeyDown)}
    >
      {terminal
        ? <circle cx="-29" r="12" fill="var(--erp-surface-bg)" stroke="currentColor" strokeWidth="3" />
        : <rect x={-width / 2} y="-17" width={width} height="34" rx="6" />}
      <text x={terminal ? 12 : 0} y="1">{label}</text>
    </g>
  )
}

// 分支的业务含义决定颜色，顺序流和 血缘与关联各自保留规定的线型与端点。
function Outcome({ tone, children }) {
  return <g data-outcome={tone} style={{ color: CONNECTION_TONES[tone] }}>{children}</g>
}

function Wire({ path, route, y, kind = 'main', showLabel = true }) {
  const { open, dash } = CONNECTIONS[kind]
  const parts = straightRuns(route)
  const run = parts.findLast(({ start, end }) => start.y === end.y)
  const x = showLabel ? visibleRun(run, 0, run === parts.at(-1) ? 9.6 : 0).x : null
  const id = useId()
  const { path: active, onPath, onKeyDown } = useContext(Interaction)
  return (
    <ConnectionTarget
      data-wire={kind}
      data-from={path.from}
      data-to={path.to}
      data-highlighted={active ? active === path : undefined}
      aria-label={onPath ? path.label : undefined}
      aria-pressed={onPath ? active === path : undefined}
      onActivate={onPath && (() => onPath(path))}
      onKeyDown={onKeyDown}
    >
      <defs>
        <marker id={id} viewBox="0 0 8 8" refX="8" refY="4" markerUnits="userSpaceOnUse" markerWidth="9.6" markerHeight="9.6" orient="auto">
          <path fill={open ? 'none' : 'currentColor'} stroke={open ? 'currentColor' : 'none'} strokeWidth="1.5" d={open ? 'M1 1 L7 4 L1 7' : 'M0 0 L8 4 L0 8 Z'} />
        </marker>
      </defs>
      <path d={route} strokeDasharray={dash || 'none'} markerEnd={`url(#${id})`} />
      {onPath && <path className="erp-rule-example__hit" d={route} />}
      {showLabel && <DiagramCaption x={x} y={y}>{path.label}</DiagramCaption>}
    </ConnectionTarget>
  )
}

function SequenceStem({ d, tip }) {
  return (
    <g aria-hidden="true">
      <path className="erp-rule-example__stem" d={d} />
      <path transform={`translate(${tip})`} fill="currentColor" d="M0 0 L-8 -4 V4 Z" />
    </g>
  )
}

function Split({ rule }) {
  const [first, second] = rule.paths
  const parallel = rule.key === 'parallel'
  return (
    <>
      <Endpoint x={44} y={50} width={84} label={first.from} />
      <SequenceStem d="M86 50 H106" tip="106 50" />
      <Gateway kind={parallel ? 'parallel' : 'exclusive'} x={118} y={50} />
      <Outcome tone={parallel ? 'textMuted' : 'success'}>
        <Wire path={first} route="M118 38 V24 H214" y={11} showLabel={!parallel} />
        <Endpoint x={256} y={24} width={84} label={first.to} />
      </Outcome>
      <Outcome tone={parallel ? 'textMuted' : 'danger'}>
        <Wire path={second} route="M118 62 V76 H214" y={63} showLabel={!parallel} />
        <Endpoint x={256} y={76} width={84} label={second.to} />
      </Outcome>
      {parallel && <DiagramCaption x={161.2} y={50}>{first.label}</DiagramCaption>}
    </>
  )
}

function Join({ paths: [first, second] }) {
  return (
    <>
      <Endpoint x={50} y={24} label={first.from} />
      <Endpoint x={50} y={76} label={second.from} />
      <Wire path={first} route="M98 24 H116 V38" showLabel={false} />
      <Wire path={second} route="M98 76 H116 V62" showLabel={false} />
      <Gateway kind="parallel" x={116} y={50} />
      <SequenceStem d="M128 50 H202" tip="202 50" />
      <DiagramCaption x={161} y={36}>{first.label}</DiagramCaption>
      <Endpoint x={250} y={50} label={second.to} />
    </>
  )
}

function Loop({ paths: [forward, repeat, back] }) {
  return (
    <>
      <Endpoint x={50} y={23} label={forward.from} />
      <SequenceStem d="M98 23 H116" tip="116 23" />
      <Gateway kind="exclusive" x={128} y={23} />
      <Outcome tone="success">
        <Wire path={forward} route="M140 23 H202" y={10} />
        <Endpoint x={250} y={23} label={forward.to} />
      </Outcome>
      <Outcome tone="warning">
        <Wire path={repeat} route="M128 35 V75 H202" y={61} />
        <Endpoint x={250} y={75} label={repeat.to} />
      </Outcome>
      <Outcome tone="success">
        <Wire path={back} route="M250 92 V108 H32 V40" y={95} />
      </Outcome>
    </>
  )
}

// 返工回到检验任务的下边缘，不再创建第二个检验节点。两处判断各有独立出口。
function ExceptionReturn({ paths: [pass, failed, back, stop] }) {
  return (
    <>
      <Endpoint x={45} y={22} width={78} label={pass.from} />
      <SequenceStem d="M84 22 H141" tip="141 22" />
      <Gateway kind="exclusive" x={153} y={22} />
      <Outcome tone="success">
        <Wire path={pass} route="M165 22 H215" y={9} />
        <Endpoint x={256} y={22} width={82} label={pass.to} />
      </Outcome>
      <Outcome tone="warning">
        <Wire path={failed} route="M153 34 V46 H78 V57" y={34} />
        <Endpoint x={78} y={74} width={72} label={failed.to} />
      </Outcome>
      <SequenceStem d="M114 74 H141" tip="141 74" />
      <Gateway kind="exclusive" x={153} y={74} />
      <Outcome tone="success">
        <Wire path={back} route="M153 86 V114 H25 V39" y={102} />
      </Outcome>
      <Outcome tone="danger">
        <Wire path={stop} route="M165 74 H215" y={61} />
        <Endpoint x={256} y={74} label={stop.to} terminal />
      </Outcome>
    </>
  )
}

// Small, fixed topologies keep line labels readable inside the legend and side panel.
export default function BusinessConnectionDiagram({ rule, interaction }) {
  const { key, paths, label, example } = rule
  const [first] = paths
  const relation = isLineageLink(rule)
  const kind = relation ? key : 'main'
  const height = key === 'exception-return' ? 118 : key === 'loop' ? 114 : paths.length === 1 ? 56 : 100
  const drawing = useRef(null)
  useLayoutEffect(() => {
    const svg = drawing.current
    // The upper caption and the return line can extend beyond the endpoints.
    // Shift the viewing window without changing the shared scale or the wiring.
    const center = () => {
      const box = svg.getBBox()
      if (!box.width || !box.height) return
      svg.setAttribute('viewBox', `${box.x + (box.width - 300) / 2} ${box.y + (box.height - height) / 2} 300 ${height}`)
    }
    center()
    const resize = new ResizeObserver(center)
    resize.observe(svg)
    const { fonts } = svg.ownerDocument
    fonts.addEventListener('loadingdone', center)
    return () => {
      resize.disconnect()
      fonts.removeEventListener('loadingdone', center)
    }
  }, [rule, height, interaction])
  return (
    <svg
      ref={drawing}
      className="erp-rule-example"
      data-example={key}
      data-notation={relation ? 'lineage' : 'bpmn'}
      viewBox={`0 0 300 ${height}`}
      role={interaction?.onNode || interaction?.onPath ? 'group' : 'img'}
      aria-label={`${label}示例 · ${example}`}
    >
      <Interaction.Provider value={interaction ?? readOnly}>
        {key === 'exception-return' ? <ExceptionReturn paths={paths} /> :
          key === 'loop' ? <Loop paths={paths} /> : key === 'join' ? <Join paths={paths} /> :
          paths.length === 2 ? <Split rule={rule} /> : (
            <>
              <Endpoint x={50} y={30} label={first.from} />
              <Outcome tone={CONNECTIONS[kind].tone}>
                <Wire path={first} route="M98 30 H202" y={16} kind={kind} />
                <Endpoint x={250} y={30} label={first.to} />
              </Outcome>
            </>
          )}
      </Interaction.Provider>
    </svg>
  )
}
