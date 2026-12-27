import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConnectionSample, StaticConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import { diagramNotations } from '@/common/components/diagram/diagramNotation.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import {
  architectureKeys,
  associationKeys,
  decisionKeys,
  entityKeys,
  messageKeys,
  stateKeys,
  symbolKeys,
  transitionExample,
} from '../config/devLegendExamples.mjs'
import { integrationERD } from '../config/devIntegrationErdSource.mjs'
import { NotationMark } from './flow-state/BusinessChainSymbol.jsx'
import { BusinessChainLegendReference } from './flow-state/BusinessChainLegend.jsx'
import BpmnLegend, { bpmnSymbolTypes } from './flow-state/BpmnLegend.jsx'
import DevInteractionExamples from './DevInteractionExamples.jsx'
import { ExampleHeading, LegendGuideHeading } from './LegendPurpose.jsx'
import DevStateLegend from './DevStateLegend.jsx'
import { WorkbenchNotice } from './WorkbenchPattern.jsx'
import '../styles/dev-legend-examples.css'

const bpmnExamples = {
  sequence: ['登记采购到货', '按实收行', '逐行待检'],
  conditional: ['核对齐套', '可领', '领料'],
  message: ['供应商', '发货通知', '采购方'],
  dataassociation: ['原采购订单', '作为输入', '登记到货'],
  association: ['入库条件', '说明对象', '仓库入库'],
}

export function examplesFor(topic, wires) {
  switch (topic) {
    case 'bpmn':
      if (!Object.keys(bpmnSymbolTypes).length) return []
      return Object.entries(bpmnExamples).map(([key, [from, action, to]]) => ({
        key,
        ...bpmnSymbolTypes[key],
        from,
        action,
        to,
        notation: 'bpmn',
      }))
    case 'state':
      return stateKeys
    case 'symbols':
      return symbolKeys
    case 'drd':
      return decisionKeys()
    case 'entities':
      return entityKeys(integrationERD)
    case 'sequence':
      return messageKeys
    case 'system':
      return architectureKeys
    case 'lineage': {
      if (!wires.length || !businessConnectionRules.size) return []
      const data = wires.map(({ kind, label, appearance, meaning }) => {
        const rule = businessConnectionRules.get(kind)
        const [path] = rule.paths
        return {
          key: kind,
          kind,
          name: label,
          appearance,
          hint: meaning,
          notation: 'lineage',
          from: path.from,
          action: path.label,
          to: path.to,
          detail: rule.description,
        }
      })
      return [...data, ...associationKeys]
    }
    default:
      throw new Error('未登记的图例主题')
  }
}

function Sample({ item }) {
  if (item.sample) return item.sample
  if (item.example) return <NotationMark kind={item.key} />
  const line = <ConnectionSample kind={item.kind} notation={item.notation} />
  return item.appearance ? (
    <span role="img" aria-label={item.appearance} data-wire={item.kind}>
      {line}
    </span>
  ) : (
    line
  )
}

function Messages({ selected, pick }) {
  const [call] = messageKeys
  const area = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(area.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="erp-legend-plot erp-legend-messages">
      <strong className="erp-legend-lane">{call.from}</strong>
      <strong className="erp-legend-lane">{call.to}</strong>
      {messageKeys.map((item) => (
        <button
          type="button"
          key={item.key}
          data-returned={item.from === call.to}
          onClick={() => pick(item.key)}
          aria-pressed={selected === item.key}
        >
          <span className="erp-legend-message-label">{item.action}</span>
          <svg width="100%" height="16" ref={item === call ? area : undefined} aria-hidden="true">
            {width > 0 && <StaticConnectionPath edge={item} d={`M0 8 H${width}`} strokeWidth="1.7" />}
          </svg>
        </button>
      ))}
    </div>
  )
}

function Example({ item, reset, pick }) {
  const state = item.notation === 'state'
  const sample = state ? transitionExample(item.kind) : item
  const field = item.notation === 'entities' && item.kind === 'main'
  return (
    <>
      <header>
        <ExampleHeading>{sample.source || item.name}</ExampleHeading>
        <span>{item.hint}</span>
        <ToolbarButton size="small" onClick={reset}>
          {state ? '返回工程用料审批' : '重置示例'}
        </ToolbarButton>
      </header>
      {item.notation === 'sequence' ? (
        <Messages selected={item.key} pick={pick} />
      ) : (
        <div className="erp-legend-plot erp-legend-pair" data-example-type={item.notation} data-sample={item.key}>
          {item.example ? (
            <>
              <Sample item={item} />
              <strong>{item.example}</strong>
            </>
          ) : (
            <>
              <strong>
                {sample.from}
                {field && <small>PK 订单 ID</small>}
              </strong>
              <span className="erp-legend-link">
                {sample.action}
                <Sample item={item} />
              </span>
              <strong>
                {sample.to}
                {field && <small>FK 订单 ID</small>}
              </strong>
            </>
          )}
        </div>
      )}
      {!item.example && <p>{sample.detail || diagramNotations[item.notation].scope}</p>}
    </>
  )
}

export default function DevLegendExamples({ topic, wires }) {
  const type = topic.value
  const items = useMemo(() => examplesFor(type, wires), [type, wires])
  const process = type === 'bpmn'
  const state = type === 'state'
  const initial = state || process ? [] : [items[0]?.key]
  const [selection, setSelection] = useState(initial)
  const [focus, setFocus] = useState(null)
  const root = useRef(null)
  const selected = items.find((item) => item.key === selection[0])
  const approval = state && (!selected || ['main', 'exception'].includes(selected.key))
  const reset = () => {
    // 返回按钮和独立示例会被卸载，先把键盘焦点还给发起选择的线样。
    const panel = root.current
    if (panel?.querySelector('.erp-legend-example')?.contains(document.activeElement) && (process || state && !approval)) {
      panel.querySelector('[data-legend-key][aria-pressed="true"]')?.focus({ preventScroll: true })
    }
    setSelection(initial)
    setFocus(null)
  }
  const pick = (key) => {
    setFocus(null)
    setSelection((state || process) && !focus && selection.length === 1 && selected?.key === key ? [] : [key])
  }
  const togglePath = (key) => {
    // 点选单条线期间，原来的多选只留给 Esc 恢复。主动选分类时按当前可见勾选处理。
    if (focus) {
      pick(key)
      return
    }
    setSelection(selection.includes(key) ? selection.filter((value) => value !== key) : [...selection, key])
  }
  const clear = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    // 方向示例、流程片段和弹窗各自管理退出，不清除上方图例的选择。
    if (!event.currentTarget.contains(event.target) || !event.target.closest('.erp-legend-panel, .erp-bpmn-legend')) return
    if (focus) setFocus(null)
    else reset()
  }
  if (!items.length) {
    return (
      <WorkbenchNotice tone="error" title={`${topic.label}图例暂不可用`} description="请核对图例规范和来源资料。" />
    )
  }
  return (
    <div ref={root} className="erp-notation-guide" data-topic={type} onKeyDown={clear}>
      {process ? (
        <BpmnLegend examples={bpmnExamples} selected={selected?.key} onPick={pick} />
      ) : (
        <section className="erp-legend-panel" aria-label={type === 'lineage' ? '基础线型' : `${topic.label}图例`}>
          <LegendGuideHeading topic={topic} notation={selected?.notation || type}>
            {type === 'lineage' && (
              <>
                <strong>{FLOW_LABELS.lineage} · 基础线型 · {wires.length} 种</strong>
                <span>对象关联与待核对 · {associationKeys.length} 种</span>
              </>
            )}
          </LegendGuideHeading>
          <div className="erp-legend-keys" style={{ '--legend-columns': Math.min(items.length, 5) }}>
            {items.map((item) => (
              <button
                type="button"
                key={item.key}
                data-legend-key={item.key}
                aria-pressed={!focus && selection.includes(item.key)}
                onClick={() => pick(item.key)}
              >
                <span>
                  <Sample item={item} />
                  <strong>{item.name}</strong>
                </span>
                <small>{item.hint}</small>
              </button>
            ))}
          </div>
        </section>
      )}
      {(approval || selected) && (
        <div className="erp-legend-panel erp-legend-example" data-example-key={approval ? 'review' : selected.key}>
          {approval ? (
            <DevStateLegend
              selection={selection}
              focus={focus}
              select={(key) => setFocus(key === focus ? null : key)}
              toggle={togglePath}
              reset={reset}
            />
          ) : (
            <Example item={selected} reset={reset} pick={pick} />
          )}
        </div>
      )}
      {(process || type === 'lineage') && <DevInteractionExamples topic={topic} />}
      {type === 'symbols' && <BusinessChainLegendReference />}
    </div>
  )
}
