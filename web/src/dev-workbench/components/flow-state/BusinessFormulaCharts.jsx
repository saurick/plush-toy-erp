import React, { useLayoutEffect, useRef, useState } from 'react'
import FormulaDiagram from './FormulaDiagram.jsx'
import { exampleReadings, formulaParts } from './formulaParts.mjs'
import { formulaExamples, sum } from './formulaExamples.mjs'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { businessFormulas } from '../../config/devBusinessFormulas.mjs'
import './businessFormulas.css'

const primary = 'var(--erp-primary)'
const success = 'var(--erp-visual-success-text)'
const danger = 'var(--erp-visual-danger-text)'
const ink = 'var(--erp-text)'
const border = 'var(--erp-border)'

export function useFormulaWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(320)
  useLayoutEffect(() => {
    // 首帧就按实际容器选控件，避免点击时下拉框被替换成分段选项。
    const initial = ref.current.clientWidth
    if (initial > 0) {
      setWidth(initial)
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) {
        setWidth(Math.floor(entry.contentRect.width))
      }
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

// 分栏拖动也会改变量尺和可用操作宽度，按容器而非整窗选择控件。
function FormulaChoices({ label, options, value, onChange }) {
  const [ref, width] = useFormulaWidth()
  const needed = options.reduce((sum, item) => sum + item.label.length * 16 + 34, 0)
  return (
    <div className="erp-business-formulas__choices" ref={ref}>
      {width >= needed
        ? <SlidingSegmented aria-label={label} options={options} value={value} onChange={onChange} />
        : <FixedFilterPicker label={label} options={options} value={value} onChange={onChange} />}
    </div>
  )
}

function MeasurePart({ label, value, reading, inspect, children, transform }) {
  const activate = () => inspect(label)
  return (
    <g
      role="button"
      tabIndex={0}
      transform={transform}
      aria-label={value}
      data-measure={label}
      aria-pressed={reading.includes(label)}
      onClick={activate}
      onKeyDown={(event) => {
        if (!['Enter', ' '].includes(event.key)) {
          return
        }
        event.preventDefault()
        if (!event.repeat) {
          activate()
        }
      }}
    >
      {children}
    </g>
  )
}

function Measures({ width, tracks, reading, inspect }) {
  const columns = Math.max(1, Math.floor(width / 162))
  const span = width - 56
  let height = 0
  const groups = tracks.map(({ title, segments, max, totalLabel }) => {
    const heading = <text x="4" y="14" fontWeight="600">{title}</text>
    const top = height
    height += 76 + Math.ceil(segments.length / columns) * 22
    return (
      <g key={title} transform={`translate(0 ${top})`}>
        {totalLabel ? (
          <MeasurePart label={totalLabel} value={title} reading={reading} inspect={inspect}>{heading}</MeasurePart>
        ) : heading}
        {[0, 0.5, 1].map((ratio) => (
          <g key={ratio} transform={`translate(${28 + span * ratio} 0)`}>
            <text textAnchor="middle" y="36">{max * ratio}</text>
            <path d="M0 39V65" stroke={border} />
          </g>
        ))}
        <rect x="28" y="43" width={span} height="18" fill={border} fillOpacity=".4" />
        {segments.map(({ label, value, offset, color }, i) => (
          <MeasurePart
            key={label}
            label={label}
            reading={reading}
            inspect={inspect}
            value={`${title} · ${label} ${value} · 分段累计 ${Number((offset + value).toFixed(6))}`}
          >
            <rect x={28 + offset / max * span} y="43" width={value / max * span} height="18" fill={color} stroke="var(--erp-surface-bg-soft)" />
            <g transform={`translate(${4 + i % columns * width / columns} ${82 + Math.floor(i / columns) * 22})`}>
              <text>{label} {value}</text>
            </g>
          </MeasurePart>
        ))}
      </g>
    )
  })
  return <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-label={tracks.map((item) => item.title).join('，')} fill={ink} fontSize="13">{groups}</svg>
}

const waterfallIncrease = { color: success, label: '增加（＋）' }
const waterfallDecrease = { color: danger, label: '减少（−）' }
const waterfallBalance = { color: primary, label: '结余（不再累加）' }
const balanceDash = '3 2'

function formulaLegend({ changes, limits, request, steps, tracks }) {
  if (changes) {
    return [
      ...(changes.some((value) => value > 0) ? [waterfallIncrease] : []),
      ...(changes.some((value) => value < 0) ? [waterfallDecrease] : []),
      waterfallBalance,
      {
        label: '上一步余额',
        sample: <svg width="24" height="12" aria-hidden="true"><path d="M0 6H24" stroke={ink} strokeDasharray={balanceDash} /></svg>,
      },
    ]
  }
  if (limits) {
    return [
      { label: '可用上限', color: primary },
      { label: '竖线 · 本次申请量' },
      ...(limits.some(([, , value]) => value < request) ? [{ label: '条纹 · 不足量', color: danger }] : []),
    ]
  }
  if (steps) {
    return [{ label: '序号 · 核对顺序' }, { color: 'var(--erp-primary-strong)', label: '粗体 · 本步取值或结果' }]
  }
  return [
    ...tracks.flatMap(({ title, segments }) => segments
      .filter(({ value }) => value > 0)
      .map(({ label, color }) => ({ group: tracks.length > 1 ? title : undefined, label, color }))),
    { label: '色段长度 · 分项数值' },
    { label: '色段右端 · 本组累计值' },
    ...(tracks.some(({ segments, max }) => sum(segments.map(({ value }) => value)) < max)
      ? [{ color: border, label: '浅色底轨 · 距刻度上限的差额' }] : []),
  ]
}

function Waterfall({ width, changes, labels, title, reading, inspect }) {
  const total = sum(changes)
  const steps = [...changes, total]
  const slot = (width - 12) / steps.length
  const peak = Math.max(...changes.map((_, i) => sum(changes.slice(0, i + 1))))
  const y = (amount) => 170 - amount * 151 / peak
  return (
    <svg viewBox={`0 0 ${width} 215`} role="group" aria-label={`${title}，${labels.at(-1)} ${total}`} fill={ink} fontSize="12">
      <path d={`M4 170H${width - 4}`} stroke={ink} />
      {steps.map((amount, i) => {
        const last = i === changes.length
        const before = last ? 0 : sum(changes.slice(0, i))
        const after = before + amount
        const top = y(Math.max(before, after))
        const { color } = last ? waterfallBalance : amount < 0 ? waterfallDecrease : waterfallIncrease
        return (
          <MeasurePart
            key={labels[i]}
            label={labels[i]}
            transform={`translate(${6 + slot * i} 0)`}
            reading={reading}
            inspect={inspect}
            value={last ? `${labels[i]}合计 ${total}` : `${labels[i]} · ${before} ${amount < 0 ? '−' : '+'} ${Math.abs(amount)} = ${after}`}
          >
            <rect x={slot * 0.15} y={top} width={slot * 0.7} height={Math.abs(y(before) - y(after))} fill={color} />
            {!last && <line x1={slot * 0.85} x2={slot * 1.15} y1={y(after)} y2={y(after)} stroke={ink} strokeDasharray={balanceDash} />}
            <text textAnchor="middle" x={slot / 2} y={top - 6}>{!last && amount > 0 ? '+' : ''}{amount}</text>
            <text textAnchor="middle" x={slot / 2} y="190">{labels[i]}</text>
          </MeasurePart>
        )
      })}
    </svg>
  )
}

function ChartControls({ group, index, setIndex }) {
  const [, choices] = formulaExamples[group]
  if (choices.length < 2) {
    return null
  }
  return <FormulaChoices label="切换算例" options={choices.map((label, value) => ({ value, label }))} value={index} onChange={setIndex} />
}

export function TaskConservationControls(props) {
  return <ChartControls group="task_conservation" {...props} />
}

function ReservationLimits({ example, preview, reading, inspect }) {
  const { request, limit, limits, note } = example
  const selected = reading[0] ?? limits.find(([, , value]) => value === limit)[0]
  const row = businessFormulas.find((item) => item.code === selected)
  const scale = 40
  const percent = (value) => `${value / scale * 100}%`
  return (
    <div className="erp-formula-limits">
      <div className="erp-formula-limits__result" aria-live="polite">
        <strong data-short={limit < request}>{note}</strong>
        <span>申请 {request} 件，{preview ? '建议预留' : '按两项限制最多可预留'} {limit} 件</span>
      </div>
      <div className="erp-formula-limits__axis"><span>0</span><strong>本次预留 {request} 件</strong><span>{scale} 件</span></div>
      {limits.map(([code, label, value, expression]) => (
        <button key={code} type="button" data-measure={code} aria-pressed={reading.includes(code)} onClick={() => inspect(code)}>
          <span className="erp-formula-limits__label">
            <strong>{code} {label} {value} 件</strong>
            <span data-short={value < request}>{value < request ? '不足' : '剩余'} {Math.abs(value - request)} 件</span>
          </span>
          <svg className="erp-formula-limits__bar" width="100%" height="22" aria-hidden="true">
            <rect width="100%" y="4" height="14" fill={ink} opacity="0.1" />
            <rect width={percent(value)} y="4" height="14" fill={primary} />
            {value < request && (
              <line x1={percent(value)} x2={percent(request)} y1="11" y2="11" stroke={danger} strokeWidth="14" strokeDasharray="2 3" />
            )}
            <line x1={percent(request)} x2={percent(request)} y1="0" y2="22" stroke={ink} strokeWidth="2" />
          </svg>
          <span>{expression} = {value}</span>
        </button>
      ))}
      <div className="erp-formula-limits__explain" aria-live="polite">
        <strong>{row.code} · {row.title}</strong> {row.granularity}
        <div>{row.expression}</div>
      </div>
    </div>
  )
}

function Drawing({ example, title, code, reading, inspect, children }) {
  const [ref, width] = useFormulaWidth()
  return (
    <div className="erp-business-formulas__chart" ref={ref} role="figure" aria-label={title}>
      {example.limits ? <ReservationLimits example={example} preview={code === 'P02'} reading={reading} inspect={inspect} />
        : example.steps ? (
          <ol className="erp-formula-steps">
            {example.steps.map(([label, value]) => (
              <li key={label}>
                <button type="button" data-measure={label} aria-pressed={reading.includes(label)} onClick={() => inspect(label)}>
                  {label}<strong>{value}</strong>
                </button>
              </li>
            ))}
          </ol>
        ) : example.changes
          ? <Waterfall reading={reading} inspect={inspect} width={width} changes={example.changes} labels={example.labels} title={title} />
          : <Measures reading={reading} inspect={inspect} width={width} tracks={example.tracks} />}
      <p>
        {!example.limits && <>算例 · {example.note}</>}
        {children}
      </p>
    </div>
  )
}

function Expression({ parts, selection, select }) {
  const render = ({ text, labels }, i) => !labels ? text : (
    <button
      key={i}
      type="button"
      data-formula-term={text}
      aria-pressed={selection.text ? selection.text === text : labels.some((label) => selection.labels.includes(label))}
      onClick={() => select({ text, labels })}
    >
      {text}
    </button>
  )
  return (
    <div className="erp-business-formulas__expression" aria-label="公式分项">
      <div data-expression="">{parts.fragments.map(render)}</div>
      {parts.extra.length > 0 && <div>关联条件 {parts.extra.map(render)}</div>}
    </div>
  )
}

function ExampleDiagram({ row, example, title }) {
  const [selection, select] = useState({ labels: [] })
  const notation = example.steps ? 'structure' : example.changes ? 'waterfall' : 'bars'
  const readings = exampleReadings(example)
  const parts = row && formulaParts(row, readings)
  const inspect = (label) => select({ labels: [label] })
  return (
    <FormulaDiagram
      title={`算例 · ${title}`}
      notation={notation}
      legendItems={formulaLegend(example)}
      formulaSlot={parts && <Expression parts={parts} selection={selection} select={select} />}
    >
      <Drawing example={example} title={title} code={row?.code} reading={selection.labels} inspect={inspect}>
        <span className="erp-formula-reading" aria-live="polite">
          {selection.labels.length ? (
            <>
              <strong>{selection.text || selection.labels[0]} · </strong>
              {selection.labels.map((label) => readings.get(label)).join('；')}
              {row && <><br />{row.roundingAndBoundary}</>}
            </>
          ) : row ? '点选原式中的分项或图中数值，核对取值与边界。' : '点选色段或下方数值查看累计值'}
        </span>
      </Drawing>
    </FormulaDiagram>
  )
}

export function FormulaChart({ row, controlledIndex }) {
  const group = row?.visualGroup || 'task_conservation'
  const [index, setIndex] = useState(group === 'reservation_limit' ? 2 : row?.code === 'F25' ? 1 : 0)
  const [title, , generate] = formulaExamples[group]
  const current = controlledIndex ?? index
  const example = generate(current, row?.code)
  return (
    <div className="erp-formula-example">
      {controlledIndex == null && !['F14', 'W01', 'W02'].includes(row.code) && (
        <ChartControls group={group} index={index} setIndex={setIndex} />
      )}
      <ExampleDiagram key={current} row={row} example={example} title={title} />
    </div>
  )
}

export function TaskConservationChart({ index }) {
  return <FormulaChart controlledIndex={index} />
}
