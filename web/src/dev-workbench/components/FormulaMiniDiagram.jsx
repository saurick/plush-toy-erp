import { buildFulfillmentChain } from '../config/devFulfillmentChain.mjs'
import { modelLibrary } from '../config/devModelLibrary.mjs'
import { modelFormulas, splitResult } from '../config/devModelFormulas.mjs'
import { formulaExamples, sum } from './flow-state/formulaExamples.mjs'

const ink = 'var(--erp-text-primary, var(--erp-text))'
const muted = 'var(--erp-text-secondary, var(--erp-text-muted))'
const accent = 'var(--erp-primary-strong)'
const green = 'var(--erp-visual-success-text)'
const amber = 'var(--erp-warning-text)'
const red = 'var(--erp-danger-text, var(--erp-visual-danger-text))'
const border = 'var(--erp-border)'
const paper = 'var(--erp-surface-bg-soft)'
const stages = buildFulfillmentChain().phases.flatMap(({ entries }) => entries).length

function Label({ x, y, color = ink, anchor = 'middle', children }) {
  return <text x={x} y={y} textAnchor={anchor} dominantBaseline="central" fill={color} fontSize="15">{children}</text>
}

function Box({ x, y, width, color = accent, children }) {
  return (
    <g>
      <rect x={x} y={y - 14} width={width} height="28" rx="6" stroke={color} fill={paper} />
      <Label x={x + width / 2} y={y} color={color}>{children}</Label>
    </g>
  )
}

// 箭头端点与框边共用坐标，水平箭头向右，分流可向上或向下。
function Arrow({ d, x, y, color = muted, turn = 0, dashed = false }) {
  return (
    <g>
      <path d={d} stroke={color} strokeWidth="1.6" strokeDasharray={dashed ? '4 3' : undefined} fill="none" />
      <path transform={`translate(${x} ${y}) rotate(${turn})`} d="M0 0L-7 -4V4Z" fill={color} />
    </g>
  )
}

function Carrier({ parts }) {
  return (
    <>
      {parts.map((item, i) => <Box key={item} x={10 + 112 * i} y={22} width={92}>{item}</Box>)}
      <Arrow d="M102 22H122" x={122} y={22} />
      <Arrow d="M214 22H234" x={234} y={22} />
      <Box x={10} y={62} width={92}>{parts[1]}</Box>
      <Arrow d="M102 62H132M156 62H186" x={186} y={62} dashed color={red} />
      <path d="M136 54L152 70M136 70L152 54" stroke={red} strokeWidth="3" />
      <Box x={186} y={62} width={140} color={red}>写入账本 Write</Box>
      <Label x={168} y={94} color={red}>无独立写入口 · 交集为空</Label>
    </>
  )
}

// 每侧预留六个全宽字符，长节点名按行增高，保留完整交接身份。
function handoffDiagram(parts, pair) {
  const names = [pair?.from?.label, pair?.to?.label]
  const lines = names.map((name) => name?.match(/.{1,6}/gu) ?? [])
  const height = 48 + Math.max(...lines.map((rows) => rows.length)) * 19
  const confirmed = pair?.from && pair.to && pair.matched
  const color = confirmed ? green : amber
  const status = confirmed ? '非空可接' : '待核交集'
  return {
    height,
    description: [names[0] || parts[0], status, names[1] || parts[1]].join(' · '),
    content: (
      <>
        <rect x="8" y="7" width="200" height={height - 14} rx="14" stroke={accent} fill="none" />
        <rect x="128" y="7" width="200" height={height - 14} rx="14" stroke={accent} fill="none" />
        <rect x="128" y="7" width="80" height={height - 14} rx="14" fill={color} fillOpacity=".13" stroke={color} />
        <Label x={168} y={height / 2} color={color}>{status}</Label>
        {parts.map((item, i) => (
          <g key={item} transform={`translate(${i ? 268 : 68} ${height / 2 - lines[i].length * 9.5})`}>
            <Label x={0} y={0} color={accent}>{item}</Label>
            {lines[i].map((line, j) => <Label key={j} x={0} y={(j + 1) * 19}>{line}</Label>)}
          </g>
        ))}
      </>
    ),
  }
}

function Tuple({ parts }) {
  return (
    <>
      <Box x={8} y={60} width={78}>{parts[0]}</Box>
      <Box x={250} y={60} width={78}>{parts[4]}</Box>
      <path d="M94 24V96M242 24V96M86 60H94" fill="none" stroke={muted} strokeWidth="1.6" />
      {parts.slice(1, 4).map((part, i) => (
        <g key={part} transform={`translate(0 ${24 + i * 36})`}>
          <Arrow d="M94 0H106" x={106} y={0} />
          <Box x={106} y={0} width={124} color={i === 2 ? green : ink}>{part}</Box>
          <path d="M230 0H242" stroke={muted} strokeWidth="1.6" />
        </g>
      ))}
      <Arrow d="M242 60H250" x={250} y={60} />
    </>
  )
}

function Split({ parts }) {
  return (
    <>
      <Arrow d="M304 37V16H238" x={238} y={16} turn={180} color={green} />
      <Label x={168} y={16} color={green}>全否 → 合并</Label>
      {parts.map((part, i) => (
        <g key={part} transform={`translate(${32 + 68 * i} 51)`}>
          <Box x={-24} y={0} width={48}>{part}</Box>
          {i < parts.length - 1 && <Arrow d="M24 0H44" x={44} y={0} />}
          <path d="M0 14V29" stroke={amber} strokeWidth="1.6" />
        </g>
      ))}
      <Arrow d="M32 80H304M168 80V94" x={168} y={94} turn={90} color={amber} />
      <Label x={168} y={107} color={amber}>任一是 → {splitResult}</Label>
    </>
  )
}

function Atlas({ parts, count }) {
  return (
    <>
      {parts.map((part, i) => (
        <g key={part} transform={`translate(0 ${22 + 34 * i})`}>
          <Box x={10} y={0} width={90}>{part}</Box>
          <path d="M100 0H121" stroke={muted} strokeWidth="1.6" />
        </g>
      ))}
      <Label x={55} y={122} color={muted}>… 共 {count} 链</Label>
      <Arrow d="M121 22V90M121 56H152" x={152} y={56} />
      <rect x="152" y="25" width="174" height="62" rx="9" fill={paper} stroke={accent} />
      <Label x={239} y={44} color={accent}>ERP</Label>
      <Label x={239} y={68}>{stages} 环节履约全景</Label>
    </>
  )
}

function Levels({ parts, count }) {
  return (
    <>
      <Box x={8} y={22} width={200}>{parts[0]}</Box>
      <Arrow d="M108 36V50" x={108} y={50} turn={90} />
      <Box x={18} y={64} width={180}>{parts[1]} ({count})</Box>
      <Arrow d="M108 78V92" x={108} y={92} turn={90} />
      <Box x={28} y={106} width={160}>{parts[2]} ({modelLibrary.nodes.length})</Box>
      <path d="M208 22H222V106H188M198 64H232" fill="none" stroke={muted} strokeWidth="1.6" />
      <rect x="232" y="8" width="96" height="112" rx="7" fill={paper} stroke={border} />
      <Label x={280} y={52} color={accent}>规则与事实</Label>
      <Label x={280} y={76}>横向全表</Label>
    </>
  )
}

function Versions({ parts }) {
  return (
    <>
      {parts.map((part, i) => (
        <g key={part} transform={`translate(0 ${24 + 40 * i})`}>
          <Box x={8} y={0} width={84}>{part}</Box>
          <Arrow d="M92 0H115" x={115} y={0} />
          <Box x={115} y={0} width={213} color={i ? green : ink}>
            {i ? '按当前生效版 v2 执行' : '沿启动冻结版 v1 跑完'}
          </Box>
        </g>
      ))}
    </>
  )
}

function Capability({ parts }) {
  return (
    <>
      {parts.map((part, i) => (
        <g key={part} transform={`translate(${6 + 84 * i} 24)`}>
          <Box x={0} y={0} width={72}>{part}</Box>
          {i < 3 && <Arrow d="M72 0H84" x={84} y={0} />}
        </g>
      ))}
      <Arrow d="M294 38V66H271" x={271} y={66} turn={180} color={green} />
      <Label x={80} y={66}>四项同时满足</Label>
      <Box x={155} y={66} width={116} color={green}>✓ 允许办理</Box>
    </>
  )
}

const models = {
  carrier: [Carrier, 112],
  tuple: [Tuple, 120],
  split: [Split, 124],
  atlas: [Atlas, 138],
  levels: [Levels, 128],
  versions: [Versions, 88],
  'effective-capability': [Capability, 90],
}

function modelDiagram(topic, context) {
  const { parts } = modelFormulas[topic]
  if (topic === 'handoff') {
    return handoffDiagram(parts, context?.pair)
  }
  const [Graphic, height] = models[topic]
  const count = context?.chainCount ?? modelLibrary.chainDefinitions.size
  return { height, content: <Graphic parts={parts} count={count} /> }
}

function Waterfall({ changes, labels }) {
  const balances = changes.map((_, i) => sum(changes.slice(0, i + 1)))
  const peak = Math.max(...balances)
  const y = (value) => 118 - value * 66 / peak
  const slot = 316 / labels.length
  const width = slot * 0.58
  return (
    <>
      <path d="M10 118H326" stroke={border} />
      {labels.map((name, i) => {
        const total = i === changes.length
        const amount = total ? sum(changes) : changes[i]
        const before = total || i === 0 ? 0 : balances[i - 1]
        const after = total ? amount : balances[i]
        const color = total ? accent : amount < 0 ? red : green
        const top = y(Math.max(before, after))
        return (
          <g key={name} transform={`translate(${10 + slot * (i + 0.5)} 0)`}>
            <Label x={0} y={37} color={color}>{!total && amount > 0 ? '+' : ''}{amount}</Label>
            <rect x={-width / 2} y={top} width={width} height={Math.abs(y(before) - y(after))} rx="2" fill={color} />
            {amount === 0 && <line x1={-width / 2} x2={width / 2} y1={top} y2={top} stroke={muted} />}
            {!total && <line x1={width / 2} x2={slot - width / 2} y1={y(after)} y2={y(after)} stroke={muted} strokeDasharray="3 2" />}
            <Label x={0} y={133}>{name}</Label>
          </g>
        )
      })}
    </>
  )
}

function Limits({ limits, request }) {
  const scale = 182 / Math.max(request, ...limits.map(([, , value]) => value))
  const gate = 96 + request * scale
  return (
    <>
      <Label x={326} y={15} anchor="end" color={amber}>竖线 · 需求 {request} 件</Label>
      {limits.map(([key, label, value], i) => (
        <g key={key} transform={`translate(0 ${46 + 34 * i})`}>
          <Label x={10} y={0} anchor="start">{label}</Label>
          <rect x="96" y="-7" width="182" height="14" rx="3" fill={border} />
          <rect x="96" y="-7" width={value * scale} height="14" rx="3" fill={accent} />
          <path d={`M${gate} -12V12`} stroke={paper} strokeWidth="6" />
          <path d={`M${gate} -12V12`} stroke={amber} strokeWidth="3" />
          <Label x={326} y={0} anchor="end" color={value >= request ? green : red}>{value}</Label>
        </g>
      ))}
    </>
  )
}

function Steps({ steps }) {
  return steps.map(([label, value], i) => (
    <g key={label} transform={`translate(0 ${43 + 40 * i})`}>
      <rect x="8" y="-14" width="320" height="28" rx="6" fill={paper} stroke={border} />
      <circle cx="25" cy="0" r="11" fill={accent} />
      <Label x={25} y={0} color={paper}>{i + 1}</Label>
      <Label x={46} y={0} anchor="start">{label}</Label>
      <Label x={318} y={0} anchor="end" color={accent}>{value}</Label>
      {i < steps.length - 1 && <Arrow d="M25 14V26" x={25} y={26} turn={90} />}
    </g>
  ))
}

function Tracks({ tracks }) {
  return tracks.map(({ title, segments, max }, i) => (
    <g key={title} transform={`translate(0 ${trackTop(tracks, i)})`}>
      <Label x={10} y={10} anchor="start">{title}</Label>
      <Label x={326} y={10} anchor="end" color={muted}>0 – {max}</Label>
      <rect x="10" y="25" width="316" height="12" rx="2" fill={border} />
      {segments.map(({ label, color, value, offset }, j) => (
        <g key={label}>
          <rect x={10 + 316 * offset / max} y="25" width={316 * value / max} height="12" fill={color} />
          <g transform={`translate(${10 + j % 2 * 160} ${54 + Math.floor(j / 2) * 20})`}>
            <rect y="-5" width="10" height="10" rx="2" fill={color} />
            <Label x={16} y={0} anchor="start">{label} {value}</Label>
          </g>
        </g>
      ))}
      {[10, 168, 326].map((x) => <path key={x} d={`M${x} 21v4`} stroke={muted} />)}
    </g>
  ))
}

// 图例按两列排在色条外，零值和六位小数也保留原值。
function trackTop(tracks, index) {
  return tracks.slice(0, index).reduce((top, track) => top + 52 + Math.ceil(track.segments.length / 2) * 20, 28)
}

function stepDiagram(steps) {
  return { kind: 'steps', height: 26 + steps.length * 40, content: <Steps steps={steps} /> }
}

function calculationDiagram(row) {
  const [, , generate] = formulaExamples[row.visualGroup]
  const sample = generate(0, row.code)
  const data = sample.mini ?? sample
  if (data.changes) {
    return { kind: 'changes', height: 150, content: <Waterfall {...data} /> }
  }
  if (data.limits) {
    return { kind: 'limits', height: 32 + data.limits.length * 34, content: <Limits {...data} /> }
  }
  if (data.steps) {
    return stepDiagram(data.steps)
  }
  return {
    kind: 'tracks',
    height: trackTop(data.tracks, data.tracks.length),
    content: <Tracks tracks={data.tracks} />,
  }
}

export default function FormulaMiniDiagram({ row, modelTopic, context }) {
  const model = modelFormulas[modelTopic]
  const { kind, height, content, description } = model
    ? modelDiagram(modelTopic, context)
    : row ? calculationDiagram(row) : stepDiagram(context.steps)
  const title = model
    ? `${model.title} · ${description ?? model.summary}`
    : row ? `${row.code} ${row.title} · 算例示意` : `${context.periodLabel} · 算例示意`
  return (
    <div className="erp-formula-ref__diagram">
      <svg
        className="erp-formula-mini-svg"
        viewBox={`0 0 336 ${height}`}
        role="img"
        aria-label={title}
        focusable="false"
      >
        <g data-mini-kind={kind ?? modelTopic}>
          {kind && <Label x={10} y={15} anchor="start" color={muted}>算例示意</Label>}
          {content}
        </g>
      </svg>
    </div>
  )
}
