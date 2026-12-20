import React, { useEffect, useMemo, useState } from 'react'
import { Button } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { ChainCapabilityLinks, ChainEvidenceLinks } from '../DevProductCoreRelations.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { BusinessConnectionRuleDetails } from './BusinessConnectionRules.jsx'
import { businessConnectionRules } from '../../config/devBusinessConnectionRuleSource.mjs'
import { checkBusinessConnectionRule } from '../../config/devBusinessConnectionRules.mjs'
import { describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import {
  businessChainApprovalReading,
  businessChainHandoffDestination,
  businessChainHandoffPeer,
  describeBusinessChainReading,
  businessChainRelationLayer,
  CHAIN_READING_LAYERS,
} from '../../config/devBusinessChainReading.mjs'

const evidenceLabels = {
  dataset: '模拟数据',
  contract_test: '规则测试',
  browser: '浏览器验证',
}

export function BusinessChainActionContracts({ catalog, chain, detailsRef, hidden, onOpenVerification }) {
  const rows = useMemo(() => {
    const nodesByKey = new Map(chain.nodes.map((node) => [node.key, node.label]))
    return chain.steps.map((step) => {
      const { condition, inputStates, outputStates } = describeDevBusinessChainStep(catalog, step)
      return {
        key: step.key,
        label: step.label,
        input: nodesByKey.get(step.ports.input.objectKey),
        output: nodesByKey.get(step.ports.output.objectKey),
        conditions: [...new Set([condition, ...inputStates].filter(Boolean))],
        results: outputStates,
        responsibility: describeDevBusinessChainResponsibility(step.responsibility),
      }
    })
  }, [catalog, chain])
  const columns = [
    { title: '动作', dataIndex: 'label', width: '21%' },
    {
      title: '前置状态',
      key: 'input',
      width: '29%',
      render: (_, { input, conditions }) => (
        <div className="erp-chain-action-contracts__cell">
          <strong>{input}</strong>
          {conditions.map((text) => <span key={text}>{text}</span>)}
        </div>
      ),
    },
    {
      title: '输出或交接',
      key: 'output',
      render: (_, { output, results }) => (
        <div className="erp-chain-action-contracts__cell">
          <strong>{output}</strong>
          {results.map((text) => <span key={text}>{text}</span>)}
        </div>
      ),
    },
    { title: '办理岗位', dataIndex: 'responsibility', width: '14%' },
    {
      title: '依据',
      key: 'evidence',
      width: 112,
      render: (_, step) => (
        <Button type="link" size="small" aria-label={`查看${step.label}的规则与验证`} onClick={(event) => onOpenVerification(chain.key, step.key, event.currentTarget)}>
          规则与验证
        </Button>
      ),
    },
  ]
  return (
    <details className="erp-chain-action-contracts" ref={detailsRef} hidden={hidden}>
      <summary>当前链路的动作合同 · {rows.length} 条</summary>
      <AppTable aria-label="当前链路的动作合同" rowKey="key" size="small" columns={columns} dataSource={rows} tableLayout="fixed" scroll={{ x: 700 }} pagination={false} />
    </details>
  )
}

export function ChainHandoffList({ catalog, chainKey, relations, activeRelations, onRelation }) {
  if (!relations.length) return <p>当前显示内容中没有链路交接。</p>
  const label = (key) => catalog.businessChains.find((chain) => chain.key === key).label
  return (
    <section aria-label="直接交接">
      <strong>直接交接 · {relations.length} 条</strong>
      {relations.map((relation) => {
        const { fromChainKey, toChainKey } = relation
        const title = chainKey
          ? fromChainKey === chainKey ? `交接至 ${label(toChainKey)}` : `来自 ${label(fromChainKey)}`
          : `${label(fromChainKey)} → ${label(toChainKey)}`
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

export function ChainPurposeDetails({ catalog, chainKey, listedHandoffs, onRelation, onOpenVerification }) {
  const { chain, inputs, outputs, handoffs } = describeBusinessChainReading(catalog, chainKey)
  return (
    <div className="erp-chain-reading-details">
      <strong>用途与交接</strong>
      <p>{chain.summary}</p>
      <WorkbenchFacts items={[
        { label: '从什么开始', value: inputs.map((node) => node.label).join('、') },
        { label: '交出什么结果', value: outputs.map((node) => node.label).join('、') },
      ]}
      />
      {handoffs.length
        ? <ChainHandoffList catalog={catalog} chainKey={chainKey} relations={handoffs} activeRelations={listedHandoffs} onRelation={onRelation} />
        : <p>当前目录尚未登记这条链路的对外交接。</p>}
      {onOpenVerification ? (
        <>
          <AppSelect
            aria-label="选择本链动作查看规则与验证"
            placeholder="选择动作查看规则与验证"
            options={chain.steps.map(({ key, label }) => ({ value: key, label }))}
            onChange={(key) => { if (key) onOpenVerification(chain.key, key, document.activeElement) }}
          />
          <ChainCapabilityLinks chainKey={chain.key} explorerPurpose={{ chainKey }} />
          <section className="erp-dev-reading-section">
            <h3>数据与验证（{chain.acceptanceScenarios.length} 类场景）</h3>
            <ChainEvidenceLinks chainKey={chain.key} explorerPurpose={{ chainKey }} />
            <WorkbenchFacts
              items={chain.acceptanceScenarios.map((scenario) => ({
                label: scenario.label,
                value: scenario.evidenceModes.map((mode) => evidenceLabels[mode]).join('、'),
              }))}
            />
          </section>
        </>
      ) : null}
      <section>
        <h3>流程地图与实际进度有什么区别？</h3>
        <p>地图说明规则、分支与交接；某笔业务可能按行、按批并行推进，实际经过以任务、单据和事实记录为准。</p>
        <p>责任、放行条件和事实结果是规则边界；展开节点不改变业务规则。链路放在同一张图上，不单独证明业务覆盖完整。</p>
      </section>
    </div>
  )
}

export function ChainHandoffDetails({ catalog, library, relation, originChainKey, onNavigate }) {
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
      <BusinessConnectionRuleDetails check={checkBusinessConnectionRule(businessConnectionRules, library, { overview: relation })} omit={['condition', 'target']} />
      <p>{destination.chain.summary}</p>
      {peerNode ? null : <p className="erp-chain-design__muted">此关系登记到链路，具体接点待核对。</p>}
      <Button type="primary" onClick={() => onNavigate(destination.chain.key, peerKey ? 'mainline' : undefined, undefined, peerNode?.key)}>
        {peerKey ? '查看对方步骤' : '进入目标链'}
      </Button>
    </div>
  )
}

export function ChainApprovalDetails({ library, choices, onHighlight }) {
  const [choiceKey, setChoiceKey] = useState(choices[0].key)
  const choice = choices.find((item) => item.key === choiceKey) || choices[0]
  const [outcomeKey, setOutcomeKey] = useState('all')
  const reading = useMemo(() => businessChainApprovalReading(library, choice, outcomeKey), [library, choice, outcomeKey])
  useEffect(() => {
    // 节点库没有外部画布。切换分支或卸载时只清理实际建立的高亮。
    if (typeof onHighlight !== 'function') return undefined
    onHighlight(reading.nodeIds)
    return () => onHighlight(null)
  }, [onHighlight, reading])
  return (
    <div className="erp-chain-reading-details">
      <div className="erp-approval-choices">
        {choices.length > 1 ? (
          <AppSelect
            aria-label="查看哪项审批"
            value={choice.key}
            allowClear={false /* 不可清空：路径预览必须选定一项已登记审批。 */}
            options={choices.map((item) => ({ value: item.key, label: item.definition.label }))}
            onChange={(key) => { setChoiceKey(key); setOutcomeKey('all') }}
          />
        ) : <strong>{choice.approval.label}</strong>}
        <SlidingTabList
          aria-label="审批结果路径"
          value={reading.outcome?.key ?? 'all'}
          options={[
            { value: 'all', label: '全部分支' },
            ...choice.outcomes.map((item) => ({
              value: item.key,
              label: item.branchLabel || item.label,
            })),
          ]}
          onChange={setOutcomeKey}
        />
      </div>
      <BusinessFlowDiagram
        relationships
        detailed
        flow={reading.graph}
        label={`${choice.approval.label}所选结果路径`}
        selectedKey={reading.outcome?.key}
        legend="审批路径预览"
      />
    </div>
  )
}
