import React, { useMemo } from 'react'
import { Button } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import {
  businessChainNodeContext,
  businessNodeStatePreview,
  businessChainNeighbors,
} from '../../config/devBusinessChainDesignView.mjs'
import { businessChainApprovalChoices } from '../../config/devBusinessChainReading.mjs'
import { purchaseChainEdgeContract, purchaseChainReceiptContext } from '../../config/devPurchaseChainContracts.mjs'
import { buildDevFlowStateRuleGraph } from '../../pages/devFlowStateRulePresentation.mjs'
import { NodeComposition, NodeRelations } from './BusinessNodeFlow.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { ChainApprovalDetails } from './BusinessChainReadingDetails.jsx'

export function PurchaseChainRelationDetails({ library, relation, onOpenPurchaseReadback }) {
  const contract = purchaseChainEdgeContract(library, relation)
  if (!contract) return null
  return (
    <section aria-label="连线含义">
      <h4>{contract.kind}</h4>
      <p>{contract.detail}</p>
      {onOpenPurchaseReadback && [relation.from, relation.to].some((id) => purchaseChainReceiptContext(library.byId.get(id))) ? (
        <Button onClick={onOpenPurchaseReadback}>核对同一张收货单</Button>
      ) : null}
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

export function ChainBranchRelationDetails({ catalog, library, relation, onInspect, onOpenPurchaseReadback }) {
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
      <PurchaseChainRelationDetails library={library} relation={relation} onOpenPurchaseReadback={onOpenPurchaseReadback} />
      <section data-reading-group>
        <h3>关系依据与完整条件</h3>
        <ChainDesignEvidence evidence={evidence} />
      </section>
    </div>
  )
}

function NodeStates({ catalog, node, context }) {
  const { flows, initial, associated } = businessNodeStatePreview(catalog, node, context)
  if (!flows.length) return <p>未登记状态对象</p>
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

function BusinessChainDesignDetails({ catalog, library, entry, onExpand, onHighlight, onOpenPurchaseReadback }) {
  const { node } = entry
  const context = useMemo(() => businessChainNodeContext(library, node.id), [library, node.id])
  const approvals = useMemo(() => businessChainApprovalChoices(catalog, library, node), [catalog, library, node])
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
  const readback = onOpenPurchaseReadback && purchaseChainReceiptContext(node)
  return (
    <div className="erp-node-diagrams" aria-label="节点资料">
      <NodeComposition
        library={library}
        entry={entry}
        facts={action && actionPortFacts(node, action)}
        condition={condition}
        summary={summary}
      >
        {(onExpand || readback) && (
          <div className="erp-chain-design__actions">
            {onExpand && (
              <>
                <ToolbarButton onClick={() => onExpand('upstream')}>显示直接上游</ToolbarButton>
                <ToolbarButton onClick={() => onExpand('downstream')}>显示直接下游</ToolbarButton>
              </>
            )}
            {readback && <ToolbarButton onClick={onOpenPurchaseReadback}>核对同一张收货单</ToolbarButton>}
          </div>
        )}
      </NodeComposition>
      <NodeStates catalog={catalog} node={node} context={context} />
      <NodeRelations library={library} node={node} context={context} />
      {approvals.length > 0 && <ChainApprovalDetails library={library} choices={approvals} onHighlight={onHighlight} />}
    </div>
  )
}

export default BusinessChainDesignDetails
