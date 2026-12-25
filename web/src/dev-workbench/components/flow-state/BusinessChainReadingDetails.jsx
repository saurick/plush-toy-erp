import React, { useEffect, useMemo, useState } from 'react'
import { Button } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { WorkbenchFacts, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import { approvalGraph } from '../../config/devBpmn.mjs'
import { businessChainStepStates, describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import {
  businessChainApprovalReading,
  businessChainHandoffDestination,
  businessChainHandoffPeer,
  describeBusinessChainReading,
  businessChainRelationLayer,
  CHAIN_READING_LAYERS,
} from '../../config/devBusinessChainReading.mjs'

export function BusinessChainActions({ catalog, chain, onLocate, selected, setSelected, search }) {
  const rows = useMemo(() => {
    const names = new Map(chain.nodes.map((node) => [node.key, node.label]))
    return chain.steps.map((step) => {
      const description = describeDevBusinessChainStep(catalog, step)
      const states = businessChainStepStates(catalog, step)
      const input = names.get(step.ports.input.objectKey)
      const output = names.get(step.ports.output.objectKey)
      const responsibility = describeDevBusinessChainResponsibility(step.responsibility)
      const conditions = [...new Set([description.condition, ...description.inputStates].filter(Boolean))]
      const results = description.outputStates
      const summary = (items, object) => {
        if (!items.length) return object
        const groups = new Map()
        for (const state of items) {
          if (!groups.has(state.machineKey)) groups.set(state.machineKey, { object: state.object, labels: new Set() })
          groups.get(state.machineKey).labels.add(state.label)
        }
        return [...groups].map(([key, group]) => <div key={key}>{group.object} · {[...group.labels].join('、')}</div>)
      }
      return {
        ...description,
        step,
        input,
        output,
        conditions,
        results,
        responsibility,
        before: summary(states.input, input),
        after: summary(states.output, output),
        keywords: [step.label, input, output, responsibility, ...conditions, ...results].join(' ').toLowerCase(),
      }
    })
  }, [catalog, chain])
  const term = search.trim().toLowerCase()
  const matches = rows.filter((row) => row.keywords.includes(term))
  const current = matches.find((row) => row.key === selected) || matches[0]
  const columns = [
    { title: '动作', dataIndex: 'label', width: '32%' },
    { title: '办理岗位', dataIndex: 'responsibility', width: '18%' },
    { title: '前置状态', dataIndex: 'before' },
    { title: '输出或交接', dataIndex: 'after' },
  ]
  return (
    <section className="erp-chain-actions" aria-label="动作清单">
      <strong role="status">{chain.label} · {matches.length} / {rows.length} 条动作</strong>
      <SplitLayout
        resizable
        active={Boolean(current)}
        resizeRight
        label="调整动作详情宽度"
        storageKey="plush_dev_chain_action_width"
        initialRatio={0.34}
        min={304}
        max={620}
        minOther={510}
        stackAt={820}
      >
        <div className="erp-chain-actions__list">
          <AppTable
            aria-label="当前链路的动作清单"
            rowKey="key"
            size="small"
            columns={columns}
            dataSource={matches}
            onRow={(row) => ({
              ...recordRowAction((trigger) => {
                setSelected(row.key)
                const area = trigger.closest('.app-split-layout')
                if (area.dataset.splitLayout === 'stack') area.querySelector('aside').scrollIntoView({ block: 'nearest' })
              }, { title: '查看办理条件与结果', popup: false }),
              'aria-selected': row === current,
            })}
            tableLayout="fixed"
            scroll={{ x: 510 }}
            pagination={false}
          />
        </div>
        {current && (
          <aside className="erp-chain-reading-details" aria-label="办理条件与结果">
            <h3>{current.label}</h3>
            <WorkbenchToolbar>
              <ToolbarButton onClick={() => onLocate(current.step)}>在图中定位</ToolbarButton>
            </WorkbenchToolbar>
            <dl>
              <dt>办理岗位</dt>
              <dd>{current.responsibility}</dd>
              <dt>输入对象</dt>
              <dd>{current.input}</dd>
              <dt>办理条件</dt>
              <dd>{current.conditions.length ? current.conditions.map((text) => <div key={text}>{text}</div>) : '未另列条件'}</dd>
              <dt>输出或交接</dt>
              <dd>{current.output}</dd>
              <dt>结果状态</dt>
              <dd>{current.results.length ? current.results.map((text) => <div key={text}>{text}</div>) : '未另列状态'}</dd>
            </dl>
          </aside>
        )}
      </SplitLayout>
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

export function ChainHandoffDetails({ catalog, relation, originChainKey, onNavigate }) {
  const source = catalog.businessChains.find((chain) => chain.key === relation.fromChainKey)
  const target = catalog.businessChains.find((chain) => chain.key === relation.toChainKey)
  const peerKey = businessChainHandoffPeer(relation, originChainKey)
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
      {onNavigate && (
        <ToolbarButton type="primary" onClick={() => onNavigate(destination.chain.key, peerKey ? 'mainline' : undefined, undefined, peerNode?.key)}>
          {peerKey ? '查看对方步骤' : '进入目标链'}
        </ToolbarButton>
      )}
    </div>
  )
}

export function ChainApprovalDetails({ library, choices, onHighlight }) {
  const [focus, setFocus] = useState(null)
  const diagrams = useMemo(() => choices.map((choice) => ({
    choice, graph: approvalGraph(choice.definition, businessChainApprovalReading(library, choice, 'all').graph),
  })), [library, choices])
  useEffect(() => {
    if (!onHighlight || !focus) return undefined
    onHighlight(businessChainApprovalReading(library, focus.choice, focus.key).nodeIds)
    return () => onHighlight(null)
  }, [onHighlight, library, focus])
  return (
    <section aria-label="审批" className="erp-node-diagrams">
      {diagrams.map(({ choice, graph }) => {
        const select = (key) => {
          const outcome = choice.outcomes.find((item) => item.key === key)
          setFocus(outcome && !(focus?.choice === choice && focus.key === key) ? { choice, key } : null)
        }
        return (
          <BpmnFlow
            key={choice.key}
            label={`${choice.approval.label}全部审批分支`}
            model={graph}
            selectedKey={focus?.choice === choice ? focus.key : choice.approval.key}
            onSelect={select}
            onSelectEdge={select}
          />
        )
      })}
    </section>
  )
}
