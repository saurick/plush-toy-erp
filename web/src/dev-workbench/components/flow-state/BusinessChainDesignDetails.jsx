import React, { useMemo } from 'react'
import { Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import { CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import { businessNodeRules } from '../../config/devBusinessComposition.mjs'
import {
  businessChainNodeContext,
  businessNodeStatePreview,
  businessChainNeighbors,
} from '../../config/devBusinessChainDesignView.mjs'
import { businessChainApprovalChoices } from '../../config/devBusinessChainReading.mjs'
import { purchaseChainEdgeContract } from '../../config/devPurchaseChainContracts.mjs'
import { buildDevFlowStateRuleGraph } from '../../pages/devFlowStateRulePresentation.mjs'
import { nodePathDiagram } from '../../config/devBusinessNodeDiagrams.mjs'
import { NodeComposition, NodeRelations, NodePath } from './BusinessNodeFlow.jsx'
import { WorkbenchFacts, WorkbenchNotice } from '../WorkbenchPattern.jsx'
import { DecisionTable } from './DecisionRulesView.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { ChainApprovalDetails } from './BusinessChainReadingDetails.jsx'

export function PurchaseChainRelationDetails({ library, relation }) {
  const contract = purchaseChainEdgeContract(library, relation)
  if (!contract) return null
  return (
    <section aria-label="连线含义">
      <h4>{contract.kind}</h4>
      <p>{contract.detail}</p>
    </section>
  )
}

export function ChainDesignEvidence({ evidence }) {
  if (!evidence) return null
  return (
    <div className="erp-chain-design__evidence">
      {evidence.via ? (
        <p>
          <strong>交接依据：</strong>
          {evidence.via}
        </p>
      ) : null}
      <p>
        <strong>接入条件：</strong>
        {evidence.condition || '按下列状态与办理约束核对。'}
      </p>
      {evidence.preconditions.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {evidence.guards.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <p>
        <strong>办理岗位：</strong>
        {evidence.responsibility}
      </p>
      {evidence.results.map((text) => (
        <p key={text} className="erp-chain-design__state-path">
          {text}
        </p>
      ))}
      <p className="erp-chain-design__muted">
        依据：{evidence.chainLabel} · {evidence.label}
      </p>
    </div>
  )
}

function actionPortFacts(node, evidence) {
  const { outcomeKind } = node.source.ports
  const { inputStates = [], outputStates = [], preconditions, results } = evidence
  const reversal = outcomeKind === 'reverses'
  const checks = (!preconditions.length ? inputStates : preconditions).join('；')
  const changes = (reversal && outputStates.length ? outputStates : results).join('；')
  // 拆分审批动作的端口本身就是状态，保留带对象名的一份。
  const { stateInput, stateOutput } = evidence
  return {
    input: { label: '上游业务输入', value: node.input, isState: stateInput },
    ...(checks && checks !== node.input ? { before: { label: '前置状态', value: checks } } : {}),
    output: { label: outcomeKind === 'requires' ? '交接对象' : reversal ? '原事实引用' : '业务产出', value: node.output, isState: stateOutput },
    ...(changes && changes !== node.output ? { after: { label: '状态变化', value: changes } } : {}),
  }
}

function nodeActionEvidence(catalog, node) {
  if (node.processNode || node.splitInto?.length || !node.source.ports) return null
  return node.atomicEvidence || describeDevBusinessChainStep(catalog, node.source)
}

function branchStateTransitions(catalog, relation) {
  return (relation.evidence.step?.stateTransitionRefs || []).flatMap((reference) => {
    const flow = catalog.flows.find(({ key }) => key === reference.machineKey)
    const transition = flow?.transitions.find(({ key }) => key === reference.transitionKey)
    if (!transition) return []
    return [{
      key: `${flow.key}:${transition.key}`,
      object: flow.label,
      from: flow.states.find(({ key }) => key === transition.from).label,
      to: flow.states.find(({ key }) => key === transition.to).label,
      guard: transition.guard,
    }]
  })
}

function branchSuccessors(library, from, to) {
  const { chainKey } = library.byId.get(to)
  return businessChainNeighbors(library, to, 'downstream')
    .filter((edge) => !edge.dependency && edge.to !== from && library.byId.get(edge.to)?.chainKey === chainKey)
    .map((edge) => library.byId.get(edge.to))
}

export function ChainBranchRelationDetails({ catalog, library, relation, onInspect }) {
  const { evidence, from, to, kind, branchLabel } = relation
  const source = library.byId.get(from)
  const target = library.byId.get(to)
  const successors = branchSuccessors(library, from, to)
  const states = branchStateTransitions(catalog, relation)
  const conditions = [...new Set([...states.map(({ guard }) => guard), evidence.condition].filter(Boolean))]
  return (
    <div className="erp-chain-design__branch-relation">
      <div className="erp-chain-design__branch-relation-path" data-exception={kind === 'exception' || undefined}>
        <strong>{source.label}</strong>
        <span>{branchLabel}<ArrowRightOutlined aria-hidden="true" /></span>
        <strong>{target.label}</strong>
      </div>
      {states.map(({ key, object, from, to }) => (
        <div key={key} className="erp-chain-design__branch-state" data-exception={kind === 'exception' || undefined}>
          <small>{object}</small>
          <strong>{from} → {to}</strong>
        </div>
      ))}
      {conditions.length ? (
        <section aria-label="登记条件">
          <strong>登记条件</strong>
          {conditions.map((condition) => <p key={condition}>{condition}</p>)}
        </section>
      ) : null}
      {successors.length ? (
        <section aria-label="后续登记结果">
          <strong>后续登记结果</strong>
          <div className="erp-chain-design__related-items">
            {successors.map((node) => <Button size="small" key={node.id} onClick={() => onInspect(node.id)}>{node.label}</Button>)}
          </div>
        </section>
      ) : null}
      <PurchaseChainRelationDetails library={library} relation={relation} />
      <section data-reading-group>
        <h3>关系依据与完整条件</h3>
        <ChainDesignEvidence evidence={evidence} />
      </section>
    </div>
  )
}

export function CarrierBoundary({ node }) {
  return (
    <section aria-label="载体边界" className="erp-node-contract">
      <h3>载体边界</h3>
      <WorkbenchFacts
        layout="rows"
        items={[
        { label: '载体类型', value: CHAIN_DESIGN_TYPES[node.type] },
        { label: '办理责任', value: '单据、记录、结果或分组本身不直接执行写入。状态流转、权限守卫与事实过账归属上下游可执行动作节点。' },
      ]}
      />
    </section>
  )
}

export function ArchivePath({ catalog, library, entry }) {
  const { node } = entry
  const { flow } = useMemo(() => {
    const action = nodeActionEvidence(catalog, node)
    return nodePathDiagram(library, entry, action && actionPortFacts(node, action))
  }, [catalog, library, entry, node])
  return <NodePath flow={flow} node={node} />
}

export function NodeStates({ catalog, node, context, nodeRole }) {
  const { flows, initial, associated } = businessNodeStatePreview(catalog, node, context)
  if (!flows.length) {
    if (!nodeRole) return null
    return nodeRole === 'carrier' ? <CarrierBoundary node={node} /> : <p>未登记状态对象</p>
  }
  return (
    <section aria-label="状态" className="erp-node-diagrams">
      {flows.map((flow) => {
        const graph = buildDevFlowStateRuleGraph(flow)
        const focus = initial(flow)
        return (
          <BusinessFlowDiagram
            notation={graph.notation}
            key={flow.key}
            title={`${associated ? '关联状态' : '状态'} · ${flow.label}`}
            label={`${flow.label}状态图`}
            connectionScope={`node-state:${flow.key}`}
            detailed
            flow={graph}
            selectedKey={focus}
          />
        )
      })}
    </section>
  )
}

const tupleLabels = {
  input: 'In 输入与前态',
  guard: 'Guard 岗位、权限与守卫',
  execution: 'Exec 六层落点与正式入口',
  commit: 'Commit 事实与幂等并发边界',
  output: 'Out 产出与状态跃迁',
}

export function ActionContract({ entry, section = 'all' }) {
  const { node, contract: { fiveTuple, tables } } = entry
  const rules = businessNodeRules(node)
  return (
    <>
      {section !== 'evidence' && (
        <>
          <section aria-label="五元组契约" className="erp-node-contract">
            <h3>五元组契约</h3>
            <WorkbenchFacts
              className="erp-node-contract__tuple"
              items={Object.entries(tupleLabels).map(([key, label]) => ({
          label,
          // 办理路径已完整展示节点说明，保留其余权限、前态和逐条跃迁守卫。
          value: fiveTuple[key].filter((text) => key !== 'guard' || node.processNode || text !== node.definition).join(' · '),
        }))}
            />
          </section>
          {tables.length > 0 && (
          <section aria-label="本步决策表" className="erp-node-contract">
            <h3>本步决策表</h3>
            {tables.map((table) => (
              <div className="erp-node-contract__decision" key={table.key}>
                <strong>{table.label}</strong>
                <p>{table.scope}</p>
                {table.check.valid ? <DecisionTable entry={table} /> : (
                  <WorkbenchNotice tone="error" title={table.check.error || table.check.issues.join('。')} />
              )}
                <span>后端判断 · <code>{table.source}</code></span>
              </div>
          ))}
          </section>
      )}
        </>
      )}
      {section !== 'conditions' && (
      <section aria-label="验证与版本边界" className="erp-node-contract">
        <h3>验证与版本边界</h3>
        {rules.length ? rules.map((rule) => (
          <div key={rule.id}>
            <strong>{rule.label}</strong> · <code>{rule.id}</code> · {rule.tests.length} 个具名用例
            <p>{rule.standard}</p>
          </div>
        )) : <p>本步未绑定业务验证规则。</p>}
        <WorkbenchFacts
          layout="rows"
          aria-label="版本依据"
          items={[
          { label: '代码与目录', value: '由 Git 追溯同版代码、目录和验证定义，无需手填版本。' },
          { label: '生效配置', value: 'ActiveRevision 确定新实例采用的配置修订。' },
          { label: '在途流程', value: '涉及流程时，ProcessInstance 保留启动时冻结的定义。' },
          { label: '单据与回执', value: '按入口校验预期版本与幂等键。并发冲突先读回，同一意图按原回执恢复。' },
        ]}
        />
      </section>
      )}
    </>
  )
}

export function NodeTaskDiagrams({ catalog, library, node, context, onHighlight, archive }) {
  const approvals = useMemo(() => businessChainApprovalChoices(catalog, library, node), [catalog, library, node])
  return (
    <>
      <NodeRelations library={library} node={node} context={context} />
      {approvals.length > 0 ? (
        <ChainApprovalDetails library={library} choices={approvals} onHighlight={onHighlight} />
      ) : archive && <p>未关联独立审批流程，办理条件以所属动作的权限与规则为准。</p>}
    </>
  )
}

function BusinessChainDesignDetails({ catalog, library, entry, onExpand, onHighlight }) {
  const { node } = entry
  const context = useMemo(() => businessChainNodeContext(library, node.id), [library, node.id])
  const action = nodeActionEvidence(catalog, node)
  const evidence = node.atomicEvidence || action
  const runtimePorts = node.processNode && node.source.ports
  const approvalObjects = node.source.type === 'approval'
    ? [...new Set(businessChainNeighbors(library, node.id, 'downstream')
      .flatMap((relation) => branchStateTransitions(catalog, relation).map(({ object }) => object)))].join('、')
    : ''
  const summary = [
    evidence?.responsibility && { label: '办理岗位', value: evidence.responsibility },
    runtimePorts && {
      label: '必需输入',
      value: [
        runtimePorts.input.kind === 'business_source' ? '启动时登记的来源单据' : '上游已登记的办理结果',
        approvalObjects && `（${approvalObjects}）`,
      ].join(''),
    },
    runtimePorts && evidence.preconditions.length > 0 && { label: '前置状态', value: evidence.preconditions.join('；') },
    runtimePorts && node.source.type === 'domain_command' && evidence.results.length > 0 && { label: '办理结果', value: evidence.results.join('；') },
  ].filter(Boolean)
  const condition = evidence?.guards?.length === 1 ? evidence.guards[0] : evidence?.condition
  return (
    <div className="erp-node-diagrams" aria-label="节点资料">
      <NodeComposition
        library={library}
        entry={entry}
        facts={action && actionPortFacts(node, action)}
        condition={condition}
        summary={summary}
      >
        {onExpand && (
          <div className="erp-chain-design__actions">
            <ToolbarButton onClick={() => onExpand('upstream')}>显示直接上游</ToolbarButton>
            <ToolbarButton onClick={() => onExpand('downstream')}>显示直接下游</ToolbarButton>
          </div>
        )}
      </NodeComposition>
      <NodeStates catalog={catalog} node={node} context={context} nodeRole={entry.contract.nodeRole} />
      <NodeTaskDiagrams catalog={catalog} library={library} node={node} context={context} onHighlight={onHighlight} />
      {entry.contract.nodeRole === 'action' && <ActionContract entry={entry} />}
    </div>
  )
}

export default BusinessChainDesignDetails
