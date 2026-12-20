import React, { useState } from 'react'
import { Button } from 'antd'
import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
} from '@ant-design/icons'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import {
  checkBusinessPath,
  inspectConnection,
  nodePortLabels,
} from '../../config/devBusinessComposition.mjs'
import { isBusinessChainStep } from '../../config/devBusinessChainDesignView.mjs'
import { ownerText } from './BusinessNodeFlow.jsx'
import './businessPathCheck.css'

function Connector({ edge, choose, current }) {
  const Icon = edge.matched
    ? CheckCircleOutlined
    : edge.kind === 'blocked'
      ? StopOutlined
      : ExclamationCircleOutlined
  return (
    <button
      className="erp-path-check__link"
      data-kind={edge.kind}
      data-matched={edge.matched}
      aria-label={`核对连线 ${edge.label} ${edge.via || ''}`}
      aria-pressed={current}
      type="button"
      onClick={choose}
    >
      <b>
        <Icon /> {edge.label}
      </b>
      <span />
      {edge.branch || edge.via}
    </button>
  )
}

function checkAround(entry) {
  return [
    entry.incoming.find((edge) => edge.matched)?.from,
    entry.node.id,
    entry.outgoing.find((edge) => edge.matched)?.to,
  ]
}

export default function BusinessPathCheck({
  composition,
  rows,
  library,
  open,
}) {
  const actions = rows.filter(isBusinessChainStep)
  const center =
    actions.find(
      (node) =>
        node.type === 'business_action' &&
        checkAround(composition.get(node.id)).every(Boolean)
    ) || actions[0]
  const [choice, setChoice] = useState(null)
  const [focus, setFocus] = useState(null)
  if (!center) return null
  const path = choice || checkAround(composition.get(center.id))
  const link = (i) =>
    path[i] && path[i + 1]
      ? inspectConnection(library, path[i], path[i + 1])
      : null
  const edges = [link(0), link(1)]
  const matched = checkBusinessPath(library, path.filter(Boolean))
  const selected = edges[focus] || edges.find((edge) => edge && !edge.matched)
  const options = library.entries.flatMap(({ nodes }) =>
    nodes.filter(isBusinessChainStep).map((node) => ({
      value: node.id,
      label: [node.label, node.variantLabel || node.chainLabel].join(' · '),
      title: node.label,
    }))
  )
  const slot = (index, label) => {
    const entry = composition.get(path[index])
    const node = entry?.node
    const peers =
      index === 0
        ? composition.get(path[1]).incoming.map((edge) => edge.from)
        : index === 2
          ? composition.get(path[1]).outgoing.map((edge) => edge.to)
          : actions.map((item) => item.id)
    const near = options.filter(({ value }) => peers.includes(value))
    const other = options.filter(({ value }) => !peers.includes(value))
    return (
      <div
        className="erp-path-check__node"
        data-center={index === 1 || undefined}
        style={diagramDomainStyle(node?.domain)}
      >
        <header>
          <b>{label}</b> {node && ownerText(node)}
        </header>
        <AppSelect
          aria-label={label}
          placeholder="选择动作核对"
          showSearch
          optionFilterProp="label"
          optionLabelProp="title"
          allowClear={index !== 1}
          options={[...near, ...other]}
          value={path[index]}
          onChange={(id) => {
            setChoice(
              index === 1
                ? checkAround(composition.get(id))
                : path.map((value, i) => (i === index ? id : value))
            )
            setFocus(index === 1 ? null : index === 0 ? 0 : 1)
          }}
        />
        {node && (
          <button
            type="button"
            aria-label={`查看组合节点 ${node.label}`}
            onClick={(event) => open(node.id, event.currentTarget)}
          >
            {nodePortLabels(entry).join(' → ')}
          </button>
        )}
      </div>
    )
  }
  const connector = (i) =>
    edges[i] ? (
      <Connector
        edge={edges[i]}
        current={selected === edges[i]}
        choose={() => setFocus(i)}
      />
    ) : (
      <span className="erp-path-check__empty">未选动作</span>
    )
  return (
    <section className="erp-path-check" aria-label="组合核对">
      <header>
        <strong>组合核对</strong>
        <span>选择前后动作，点连线查条件。只核对定义，不执行办理。</span>
        <Button
          size="small"
          type="text"
          disabled={!choice && focus === null}
          onClick={() => {
            setChoice(null)
            setFocus(null)
          }}
        >
          还原示例
        </Button>
      </header>
      <div className="erp-path-check__path">
        {slot(0, '上游动作')}
        {connector(0)}
        {slot(1, '当前动作')}
        {connector(1)}
        {slot(2, '下游动作')}
      </div>
      <div
        className="erp-path-check__result"
        aria-live="polite"
        data-matched={matched.matched}
      >
        {matched.issue ||
          selected?.reason ||
          '两端按各自条件核对，同单办理还需检查岗位权限、数量和实际结果。'}
        {selected && library.byId.get(selected.to).definition && (
          <span> · {library.byId.get(selected.to).definition}</span>
        )}
      </div>
    </section>
  )
}
