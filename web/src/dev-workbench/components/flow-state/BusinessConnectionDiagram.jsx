import { createContext, useContext, useId, useLayoutEffect, useRef } from 'react'
import DiagramCaption from '../../../common/components/diagram/DiagramCaption.jsx'
import { CONNECTIONS, connectionStyle } from '../../../common/components/diagram/diagramConnections.mjs'
import { straightRuns, visibleRun } from '../../../common/components/diagram/diagramRouting.mjs'

const readOnly = {}
const Interaction = createContext(readOnly)

function selectionProps(label, selected, onSelect) {
  if (!onSelect) return {}
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    'aria-pressed': selected,
    onClick: onSelect,
    onKeyDown: (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (!event.repeat) onSelect()
    },
  }
}

function Endpoint({ x, y, label, terminal }) {
  const { node, onNode, path } = useContext(Interaction)
  const highlighted = path ? [path.from, path.to].includes(label) : node === label
  return (
    <g
      data-endpoint={label}
      data-highlighted={highlighted || undefined}
      transform={`translate(${x} ${y})`}
      {...selectionProps(label, highlighted, onNode && (() => onNode(label)))}
    >
      <rect x="-48" y="-17" width="96" height="34" rx={terminal ? 17 : 6} />
      <text y="1">{label}</text>
    </g>
  )
}

function Wire({ path, route, y, tone, showLabel = true }) {
  const { color, strokeDasharray } = connectionStyle(tone)
  const { open } = CONNECTIONS[tone]
  const parts = straightRuns(route)
  const run = parts.findLast(({ start, end }) => start.y === end.y)
  const x = showLabel ? visibleRun(run, 0, run === parts.at(-1) ? 9.6 : 0).x : null
  const id = useId()
  const { path: active, onPath } = useContext(Interaction)
  return (
    <g
      style={{ '--rule-wire-color': color }}
      data-wire={tone}
      data-from={path.from}
      data-to={path.to}
      data-highlighted={active ? active === path : undefined}
      {...selectionProps(path.label, active === path, onPath && (() => onPath(path)))}
    >
      <defs>
        <marker id={id} viewBox="0 0 8 8" refX="8" refY="4" markerUnits="userSpaceOnUse" markerWidth="9.6" markerHeight="9.6" orient="auto">
          <path fill={open ? 'none' : 'currentColor'} stroke={open ? 'currentColor' : 'none'} strokeWidth="1.5" d={open ? 'M1 1 L7 4 L1 7' : 'M0 0 L8 4 L0 8 Z'} />
        </marker>
      </defs>
      <path d={route} strokeDasharray={strokeDasharray} markerEnd={`url(#${id})`} />
      {onPath && <path className="erp-rule-example__hit" d={route} />}
      {showLabel && <DiagramCaption x={x} y={y}>{path.label}</DiagramCaption>}
    </g>
  )
}

function Split({ rule }) {
  const [first, second] = rule.paths
  const parallel = rule.key === 'parallel'
  const exception = rule.key === 'exception-return'
  return (
    <>
      <Endpoint x={50} y={50} label={first.from} />
      <path className="erp-rule-example__stem" d="M98 50 H120" />
      {parallel ? (
        <rect className="erp-rule-example__bar" x="118" y="20" width="4" height="60" />
      ) : (
        <path className="erp-rule-example__choice" d="M120 41 l9 9 -9 9 -9 -9 Z" />
      )}
      <Wire
        path={first}
        route={parallel ? 'M122 24 H202' : 'M120 41 V24 H202'}
        y={11}
        tone={parallel ? 'main' : exception ? 'return' : 'condition'}
        showLabel={!parallel}
      />
      <Wire
        path={second}
        route={parallel ? 'M122 76 H202' : 'M120 59 V76 H202'}
        y={63}
        tone={parallel ? 'main' : exception ? 'exception' : 'condition'}
        showLabel={!parallel}
      />
      {parallel && <DiagramCaption x={157.2} y={50}>{first.label}</DiagramCaption>}
      <Endpoint x={250} y={24} label={first.to} />
      <Endpoint x={250} y={76} label={second.to} terminal={exception} />
    </>
  )
}

function Join({ paths: [first, second] }) {
  return (
    <>
      <Endpoint x={50} y={24} label={first.from} />
      <Endpoint x={50} y={76} label={second.from} />
      <Wire path={first} route="M98 24 H118" tone="main" showLabel={false} />
      <Wire path={second} route="M98 76 H118" tone="main" showLabel={false} />
      <rect className="erp-rule-example__bar" x="118" y="20" width="4" height="60" />
      <path className="erp-rule-example__stem" style={connectionStyle('handoff')} d="M122 50 H201 M194 46 L201 50 L194 54" />
      <DiagramCaption x={158} y={36}>{first.label}</DiagramCaption>
      <Endpoint x={250} y={50} label={second.to} />
    </>
  )
}

function Loop({ paths: [forward, repeat, back] }) {
  return (
    <>
      <Endpoint x={50} y={23} label={forward.from} />
      <Wire path={forward} route="M98 23 H202" y={10} tone="main" />
      <Endpoint x={250} y={23} label={forward.to} />
      <Wire path={repeat} route="M67 40 V75 H202" y={61} tone="condition" />
      <Endpoint x={250} y={75} label={repeat.to} />
      <Wire path={back} route="M250 92 V108 H32 V40" y={95} tone="return" />
    </>
  )
}

// Small, fixed topologies keep line labels readable inside the legend and side panel.
export default function BusinessConnectionDiagram({ rule, interaction }) {
  const { key, paths, label, example } = rule
  const [first] = paths
  // The collapsed join shows the handoff after all prerequisites are met.
  const singleWire = key === 'join' ? 'handoff' : key === 'sequence' ? 'main' : key
  const height = key === 'loop' ? 114 : paths.length === 1 ? 56 : 100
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
      viewBox={`0 0 300 ${height}`}
      role={interaction?.onNode || interaction?.onPath ? 'group' : 'img'}
      aria-label={`${label}示例 · ${example}`}
    >
      <Interaction.Provider value={interaction ?? readOnly}>
        {key === 'loop' ? <Loop paths={paths} /> : key === 'join' && paths.length === 2 ? <Join paths={paths} /> :
          paths.length === 2 ? <Split rule={rule} /> : (
            <>
              <Endpoint x={50} y={30} label={first.from} />
              <Wire path={first} route="M98 30 H202" y={16} tone={singleWire} />
              <Endpoint x={250} y={30} label={first.to} />
            </>
          )}
      </Interaction.Provider>
    </svg>
  )
}
