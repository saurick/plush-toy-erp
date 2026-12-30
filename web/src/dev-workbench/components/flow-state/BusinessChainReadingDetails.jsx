import React from 'react'
import { Button } from 'antd'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import {
  businessChainHandoffDestination,
  describeBusinessChainReading,
  businessChainRelationLayer,
  CHAIN_READING_LAYERS,
} from '../../config/devBusinessChainReading.mjs'

export function ChainActionFacts({ facts, renderSuccessor }) {
  const { step, responsibility, input, output, before, after, successors } = facts
  return (
    <section aria-label={`登记动作：${step.label}`}>
      <strong>{step.label}</strong> · {responsibility}
      <div>输入对象 · {input}</div>
      <div>前置状态 · {before.join('；') || '未另列状态'}</div>
      {step.condition && <div>办理条件 · {step.condition}</div>}
      <div>输出或交接 · {output}</div>
      <div>结果状态 · {after.join('；') || '未另列状态'}</div>
      <div>
        相同对象的接续动作
        {!successors.length ? ' · 本链未登记后续动作' : renderSuccessor
          ? <div className="erp-chain-design__related-items">{successors.map(renderSuccessor)}</div>
          : ` · ${successors.map(({ label }) => label).join('、')}`}
      </div>
    </section>
  )
}

function ChainHandoffList({ catalog, chainKey, relations, activeRelations, onRelation }) {
  if (!relations.length) return <p>当前显示内容中没有链路交接。</p>
  const label = (key) => catalog.businessChains.find((chain) => chain.key === key).label
  return (
    <section aria-label="直接交接">
      <strong>直接交接 · {relations.length} 条</strong>
      {relations.map((relation) => {
        const { fromChainKey, toChainKey } = relation
        const title = fromChainKey === chainKey ? `交接至 ${label(toChainKey)}` : `来自 ${label(fromChainKey)}`
        return (
          <div className="erp-chain-design__state-transition" key={relation.key}>
            <Button onClick={() => onRelation(relation)}>{title}</Button>
            <p>{relation.label}{activeRelations && !activeRelations.includes(relation) ? ' · 未展开' : ''}</p>
          </div>
        )
      })}
    </section>
  )
}

export function ChainPurposeDetails({ catalog, chainKey, listedHandoffs, onRelation }) {
  const { chain, inputs, outputs, handoffs } = describeBusinessChainReading(catalog, chainKey)
  return (
    <div className="erp-chain-reading-details">
      <strong>上下游</strong>
      <p>{chain.summary}</p>
      <WorkbenchFacts items={[
        { label: '从什么开始', value: inputs.map((node) => node.label).join('、') },
        { label: '交出什么结果', value: outputs.map((node) => node.label).join('、') },
      ]}
      />
      {handoffs.length
        ? <ChainHandoffList catalog={catalog} chainKey={chainKey} relations={handoffs} activeRelations={listedHandoffs} onRelation={onRelation} />
        : <p>当前目录尚未登记这条链路的对外交接。</p>}
    </div>
  )
}

export function ChainHandoffDetails({ catalog, relation, originChainKey }) {
  const source = catalog.businessChains.find((chain) => chain.key === relation.fromChainKey)
  const target = catalog.businessChains.find((chain) => chain.key === relation.toChainKey)
  const endpoint = businessChainHandoffDestination(relation, originChainKey)
  const destination = describeBusinessChainReading(catalog, endpoint.chainKey)
  const peerNode = destination.chain.nodes.find(({ key }) => key === endpoint.nodeKey)
  const layer = CHAIN_READING_LAYERS.find((item) => item.value === businessChainRelationLayer(relation))
  return (
    <div className="erp-chain-reading-details">
      <strong>{source.label} → {target.label}</strong>
      <WorkbenchFacts items={[
        { label: '关系类型', value: layer.label },
        { label: '交接与条件', value: relation.label },
        { label: peerNode ? '对方交接节点' : '对方链路入口', value: peerNode?.label || destination.inputs.map((node) => node.label).join('、') },
      ]}
      />
      <p>{destination.chain.summary}</p>
      {peerNode ? null : <p className="erp-chain-design__muted">此关系登记到链路，具体接点待核对。</p>}
      {peerNode?.definition && <p>{peerNode.definition}</p>}
    </div>
  )
}
