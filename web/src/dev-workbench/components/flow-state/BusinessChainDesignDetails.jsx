import React, { useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowDownOutlined, ArrowRightOutlined } from '@ant-design/icons'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import {
  describeDevBusinessChainStep,
  describeDevBusinessChainResponsibility,
} from '../../config/devBusinessChainProjection.mjs'
import {
  CHAIN_DESIGN_DOMAINS,
  CHAIN_DESIGN_TYPES,
} from '../../config/devBusinessChainDesign.mjs'
import {
  businessChainNodeContext,
  businessChainNeighbors,
} from '../../config/devBusinessChainDesignView.mjs'
import { businessChainApprovalChoices } from '../../config/devBusinessChainReading.mjs'
import { purchaseChainEdgeContract, purchaseChainNodeContract, purchaseChainReceiptContext } from '../../config/devPurchaseChainContracts.mjs'
import { buildDevFlowStateRuleGraph } from '../../pages/devFlowStateRulePresentation.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { ChainApprovalDetails } from './BusinessChainReadingDetails.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'

const relationDirections = ['upstream', 'downstream']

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

export function ChainDesignEvidence({ evidence, summarizedStates = [] }) {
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
      {evidence.preconditions.filter((text) => !summarizedStates.includes(text)).map((text) => (
        <p key={text}>{text}</p>
      ))}
      {evidence.guards.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <p>
        <strong>办理岗位：</strong>
        {evidence.responsibility}
      </p>
      {evidence.results.filter((text) => !summarizedStates.includes(text)).map((text) => (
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

function nodeHandoffFacts(library, node, runtimePorts, actionEvidence, compact = false) {
  if (runtimePorts) {
    return [
      ...(!compact ? [{ label: '同一业务来源', value: <code>{runtimePorts.businessRefType}</code> }] : []),
      {
        label: '必需输入',
        value: runtimePorts.input.kind === 'business_source'
          ? '启动时登记的来源单据'
          : compact ? '上游已登记的办理结果' : <code>{runtimePorts.input.evidence}</code>,
      },
      ...runtimePorts.outputs.map(({ to, evidence }) => {
        const target = library.byId.get(`process:${node.chainKey}:${node.processNode.definitionKey}:${to}`)
        return {
          key: `${to}:${evidence}`,
          label: '交接输出',
          value: compact ? target.label : <>{target.label} · <code>{evidence}</code></>,
        }
      }),
      ...(!runtimePorts.outputs.length ? [{ label: '流程结果', value: '本次流程在此结束' }] : []),
    ]
  }
  if (actionEvidence) {
    const { outcomeKind } = node.source.ports
    const { inputStates = [], outputStates = [], preconditions, results } = actionEvidence
    const reversal = compact && outcomeKind === 'reverses'
    const checks = (compact && !preconditions.length ? inputStates : preconditions).join('；')
    const changes = (reversal && outputStates.length ? outputStates : results).join('；')
    return [
      { label: '上游业务输入', value: node.input },
      ...(checks && checks !== node.input ? [{ label: '前置状态', value: checks }] : []),
      { label: outcomeKind === 'requires' ? '交接对象' : reversal ? '原事实引用' : '业务产出', value: node.output },
      ...(changes && changes !== node.output ? [{ label: '状态变化', value: changes }] : []),
    ]
  }
  const upstream = businessChainNeighbors(library, node.id, 'upstream')
  const downstream = businessChainNeighbors(library, node.id, 'downstream')
  const producers = upstream.filter((edge) => !edge.dependency).map(({ from }) => from)
  const consumers = [
    ...downstream.map(({ to }) => to),
    ...upstream.filter((edge) => edge.dependency).map(({ from }) => from),
  ]
  const names = (ids) => [...new Set(ids)].map((id) => library.byId.get(id).label).join('、')
  return [
    { label: '形成此对象', value: names(producers) || (node.entry ? '本链路的来源' : '当前目录待登记') },
    { label: '使用或引用此对象', value: names(consumers) || (node.terminal ? '本次办理在此结束' : '当前目录待登记') },
  ]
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

function originalFactReference(library, node) {
  if (node.source.ports?.outcomeKind !== 'reverses') return null
  return library.byId.get(`node:${node.source.ports.output.objectKey}`)
}

function HandoffNodes({ items, label, direction, onInspect, onShowRelations, dependency = false }) {
  return (
    <section aria-label={label} className="erp-chain-design__handoff-nodes">
      {dependency ? <small>{label}</small> : null}
      {items.length > 3 ? (
        <Button size="small" onClick={() => onShowRelations(direction)}>查看{label}（{items.length}）</Button>
      ) : (
        <div className="erp-chain-design__branch-choices">
          {items.map(({ edge, node }) => {
            const focusKey = JSON.stringify([direction, dependency, node.id])
            const edgeLabel = edge.branchLabel || (edge.kind === 'correction' ? '过账后纠正' : edge.kind === 'exception' ? '异常与回接' : '')
            return (
              <Button
                key={node.id}
                size="small"
                className="erp-chain-design__handoff-node"
                data-handoff-focus={focusKey}
                data-dependency={dependency || undefined}
                onClick={() => onInspect(node.id, focusKey)}
              >
                <span className="erp-chain-design__handoff-label">
                  <strong>{node.label}</strong>
                  <small>{[CHAIN_DESIGN_TYPES[node.type], edgeLabel, edge.evidence.via && `经${edge.evidence.via}`].filter(Boolean).join(' · ')}</small>
                </span>
              </Button>
            )
          })}
        </div>
      )}
    </section>
  )
}

function NodeHandoffMap({ node, neighbors, onInspect, onShowRelations }) {
  const prior = neighbors.upstream.filter(({ edge }) => !edge.dependency)
  const next = neighbors.downstream.filter(({ edge }) => !edge.dependency)
  const required = neighbors.downstream.filter(({ edge }) => edge.dependency)
  const references = neighbors.upstream.filter(({ edge }) => edge.dependency)
  return (
    <section className="erp-chain-design__branch-map erp-chain-design__handoff-map" aria-label="节点上下游图">
      {prior.length ? (
        <>
          <HandoffNodes items={prior} label="上游与输入" direction="upstream" onInspect={onInspect} onShowRelations={onShowRelations} />
          <ArrowDownOutlined aria-hidden="true" />
        </>
      ) : <small className="erp-chain-design__handoff-boundary">{node.entry ? '本链路的来源' : '暂无登记的上游交接'}</small>}
      <strong className="erp-chain-design__branch-current" aria-current="true">{node.label}</strong>
      {next.length ? (
        <>
          <ArrowDownOutlined aria-hidden="true" />
          <HandoffNodes items={next} label="下游与产出" direction="downstream" onInspect={onInspect} onShowRelations={onShowRelations} />
        </>
      ) : <small className="erp-chain-design__handoff-boundary">{node.terminal ? '本次办理在此结束' : '暂无登记的下游交接'}</small>}
      {required.length ? <HandoffNodes items={required} label="前置依赖" direction="downstream" onInspect={onInspect} onShowRelations={onShowRelations} dependency /> : null}
      {references.length ? <HandoffNodes items={references} label="引用此节点的动作" direction="upstream" onInspect={onInspect} onShowRelations={onShowRelations} dependency /> : null}
    </section>
  )
}

function ApprovalBranchMap({ catalog, library, node, branches, onInspect, onInspectBranch }) {
  const incoming = businessChainNeighbors(library, node.id, 'upstream').filter((edge) => !edge.dependency)
  const predecessor = incoming.length === 1 ? library.byId.get(incoming[0].from) : null
  return (
    <section className="erp-chain-design__branch-map" aria-label="审批分支">
      {predecessor ? (
        <>
          <Button size="small" onClick={() => onInspect(predecessor.id)}>{predecessor.label}</Button>
          <ArrowDownOutlined aria-hidden="true" />
        </>
      ) : null}
      <strong className="erp-chain-design__branch-current">{node.label}</strong>
      <div className="erp-chain-design__branch-choices">
        {branches.map((relation) => {
          const target = library.byId.get(relation.to)
          const states = branchStateTransitions(catalog, relation)
          const successors = branchSuccessors(library, relation.from, relation.to)
          return (
            <div key={relation.to} className="erp-chain-design__branch-choice" data-exception={relation.kind === 'exception' || undefined}>
              <Button size="small" onClick={() => onInspectBranch(relation)}>{relation.branchLabel}<ArrowRightOutlined aria-hidden="true" /></Button>
              <div>
                <strong>{target.label}</strong>
                {states.length === 1 ? <small>{states[0].to}</small> : null}
              </div>
              {successors.length === 1 ? <small>↓ {successors[0].label}</small> : null}
            </div>
          )
        })}
      </div>
    </section>
  )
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
      <details>
        <summary>关系依据与完整条件</summary>
        <ChainDesignEvidence evidence={evidence} />
      </details>
    </div>
  )
}

function NodeDecisionOverview({ library, node, facts, actionEvidence, onInspect }) {
  const fields = facts.filter(({ label }) => label !== '前置状态')
  const outputs = new Set(['交接对象', '业务产出', '状态变化', '流程结果', '交接输出', '使用或引用此对象', '原事实引用'])
  const outcomeBranches = (id) => businessChainNeighbors(library, id, 'downstream')
    .filter((edge) => !edge.dependency && library.byId.get(edge.to)?.chainKey === node.chainKey)
  const next = outcomeBranches(node.id)
  const commonBranchCondition = next.length > 1 && next.every((edge) => edge.evidence?.condition === next[0].evidence?.condition)
    ? next[0].evidence?.condition : ''
  const condition = commonBranchCondition && node.processNode ? '按办理结果进入对应领域动作' : actionEvidence?.condition || commonBranchCondition
  const previousState = facts.find(({ label }) => label === '前置状态')
  const checks = [previousState, condition && { label: '接入条件', value: condition }].filter(Boolean)
  const originalFact = originalFactReference(library, node)
  const roles = actionEvidence?.responsibility || (node.source.responsibility
    ? describeDevBusinessChainResponsibility(node.source.responsibility)
    : node.roles.length ? describeDevBusinessChainResponsibility({ ownerPoolKeys: node.roles, mode: 'human' }) : '')
  const stages = [
    { label: '输入', items: fields.filter(({ label }) => !outputs.has(label)) },
    { label: '判断', items: checks, value: actionEvidence?.guards?.[0] || (node.splitInto?.length ? '按所选分支核对条件' : '查看登记的接入规则') },
    { label: '办理', value: roles || node.label },
    { label: '结果', items: fields.filter(({ label }) => outputs.has(label)) },
    {
      label: '分支与回接',
      value: originalFact ? (
        <Button type="link" size="small" onClick={() => onInspect(originalFact.id)}>回查{originalFact.label}</Button>
    ) : next.length ? (
      <div className="erp-chain-design__node-branches">
        {next.map((edge) => {
          const target = library.byId.get(edge.to)
          const continuation = outcomeBranches(edge.to)
            .filter(({ to }) => to !== node.id)
            .map(({ to }) => library.byId.get(to).label)
          return (
            <div key={edge.to}>
              <Button type="link" size="small" onClick={() => onInspect(target.representedBy || target.id)}>{edge.readingLabel || target.label}</Button>
              {continuation.length && !target.terminal ? <small>接续 {continuation.join('、')}</small> : null}
            </div>
          )
        })}
      </div>
    ) : node.terminal ? '本次办理在此结束' : '查看上下游及链路交接' },
  ]
  return (
    <ol className="erp-chain-design__node-decision" aria-label="节点办理总览">
      {stages.map(({ label, items, value }) => (
        <li key={label}>
          <strong>{label}</strong>
          {items?.length ? <WorkbenchFacts items={items} /> : <div>{value ?? '当前目录未登记'}</div>}
        </li>
      ))}
    </ol>
  )
}

function GroupedNodeChoices({ library, node, onInspect }) {
  return (
    <section aria-label="分组中的独立节点">
      <strong>{node.splitMode === 'sequence' ? '独立办理步骤' : '分支与具体节点'}</strong>
      <p>
        {node.splitMode === 'sequence'
          ? '选择具体步骤查看输入、输出和办理条件。'
          : '按业务来源选择分支，查看各自的输入、输出和办理条件。'}
      </p>
      {node.splitInto.map((id) => {
        const item = library.byId.get(id)
        return (
          <div key={id}>
            <Button onClick={() => onInspect(item.representedBy || id)}>{item.label}</Button>
            <small>{item.variantLabel || item.chainLabel}</small>
          </div>
        )
      })}
    </section>
  )
}

export function BusinessChainNodePorts({ catalog, library, node, onInspect, overview = false, actionEvidence = nodeActionEvidence(catalog, node) }) {
  const runtimePorts = node.processNode ? node.source.ports : null
  const facts = nodeHandoffFacts(library, node, runtimePorts, actionEvidence, overview)
  return (
    <section className="erp-chain-design__node-io" aria-label="输入与输出">
      <h4>{overview ? '办理路径' : '输入与输出'}</h4>
      {overview ? <NodeDecisionOverview library={library} node={node} facts={facts} actionEvidence={actionEvidence} onInspect={onInspect} /> : null}
      {node.splitInto?.length ? (
        <GroupedNodeChoices library={library} node={node} onInspect={onInspect} />
      ) : !overview ? <WorkbenchFacts items={facts} /> : null}
    </section>
  )
}

function StatePreview({ catalog, node }) {
  const flows = node.machineKeys
    .map((key) => catalog.flows.find((flow) => flow.key === key))
    .filter(Boolean)
  const references = node.steps.flatMap((step) =>
    node.type === 'system' ? step.resultStateRefs || [] : step.preconditionStateRefs || []
  )
  const initial = references.find((ref) => flows.some((flow) => flow.key === ref.machineKey))
  const [flowKey, setFlowKey] = useState(initial?.machineKey || flows[0]?.key)
  const flow = flows.find((item) => item.key === flowKey) || flows[0]
  const [selected, setSelected] = useState(
    initial?.stateKey || node.statePreviewStart ||
      node.steps
        .flatMap((step) => step.preconditionStateRefs || [])
        .find((ref) => ref.machineKey === flows[0]?.key)?.stateKey ||
      null
  )
  const state =
    flow?.states.find((item) => item.key === selected) || flow?.states[0]
  const graph = useMemo(() => {
    if (!flow || !state) return null
    const whole = buildDevFlowStateRuleGraph(flow)
    const transitions = whole.edges.filter((item) => item.from === state.key)
    const shown = new Set([state.key, ...transitions.map((item) => item.to)])
    return { ...whole, nodes: whole.nodes.filter((item) => shown.has(item.key)), edges: transitions }
  }, [flow, state])
  if (!flow) {
    return (
      <p>当前节点未关联单独的状态机；请按节点说明中的业务动作与结果核对。</p>
    )
  }
  const transitions = flow.transitions.filter((item) => item.from === state.key)
  const name = (key) =>
    flow.states.find((item) => item.key === key)?.label || key
  return (
    <div className="erp-chain-design__state-preview">
      <div className="erp-chain-design__state-controls">
        <AppSelect
          aria-label="查看状态对象"
          allowClear={false /* 不可清空：状态预览必须指定一个已登记对象。 */}
          value={flow.key}
          options={flows.map(({ key, label }) => ({ value: key, label }))}
          onChange={(key) => {
          setFlowKey(key)
          setSelected(null)
        }}
        />
        <AppSelect
          aria-label="选择要观察的状态"
          allowClear={false /* 不可清空：规则预览必须选定一个已登记状态。 */}
          value={state.key}
          options={flow.states.map((item) => ({ value: item.key, label: item.label }))}
          onChange={setSelected}
        />
      </div>
      <BusinessFlowDiagram
        relationships
        flow={graph}
        label={`${flow.label}所选状态的后续变化`}
        selectedKey={state.key}
        onSelect={setSelected}
        legend="所选状态用于理解规则，不表示本次业务已经处于该状态。任务完成不代表库存、出货或财务事实已生效。"
      />
      {transitions.length ? (
        transitions.map((item) => (
          <div className="erp-chain-design__state-transition" key={item.key}>
            <strong>
              {name(item.from)} → {name(item.to)}
            </strong>
            {item.label ? <p>{item.label}</p> : null}
            <p>{item.guard}</p>
            {item.systemOnly ? <p>由系统处理</p> : null}
          </div>
        ))
      ) : (
        <p>当前状态没有登记后续迁移。</p>
      )}
    </div>
  )
}

function RegisteredNodeNeighbors({ library, node, neighbors, present, onExpand, onInspect, onAdd, canvasRelations }) {
  return relationDirections.map((direction) => {
    const upstream = direction === 'upstream'
    const edges = neighbors[direction]
    return (
      <section key={direction} aria-label={upstream ? '已登记上游' : '已登记下游'} data-relation-direction={direction} tabIndex={-1}>
        <strong>{canvasRelations ? '已登记' : ''}{upstream ? '上游' : '下游'} · {edges.length}</strong>
        {edges.length ? edges.map(({ edge, node: item }) => {
          const relation = purchaseChainEdgeContract(library, edge)
          return (
            <div key={item.id} className="erp-chain-design__state-transition">
              <Button onClick={() => onInspect(item.id)}>{item.label}</Button>
              {relation ? <p>{relation.kind}</p> : null}
              <p>{edge.evidence.condition}</p>
              {onExpand ? (
                <Button
                  size="small"
                  onClick={() => onExpand(direction, item.id)}
                  aria-label={`显示直接关系：${item.label}`}
                >
                  {onAdd && !present.has(item.id) ? '加入并连接' : '显示关联线'}
                </Button>
              ) : null}
            </div>
          )
        }) : (
          <p>{!upstream && node.terminal ? '本次办理在此结束。' : '当前目录未登记此方向的接续。'}</p>
        )}
      </section>
    )
  })
}

export default function BusinessChainDesignDetails({
  catalog,
  library,
  node,
  draft,
  canvasRelations,
  onInspect,
  onExpand,
  onAdd,
  onRelation,
  onHighlight,
  onCanvas,
  onOpenPurchaseReadback,
  onInspectBranch,
}) {
  const [tab, setTab] = useState('neighbors')
  const fullRelations = useRef(null)
  const compactReading = Boolean(onInspectBranch)
  const runtimePorts = node.processNode ? node.source.ports : null
  const actionEvidence = nodeActionEvidence(catalog, node)
  const purchaseContract = purchaseChainNodeContract(node)
  const summarizedStates = actionEvidence && !compactReading
    ? [...actionEvidence.preconditions, ...(node.atomicEvidence?.results || [])]
    : []
  const neighbors = useMemo(() => Object.fromEntries(relationDirections.map((direction) => [
    direction,
    businessChainNeighbors(library, node.id, direction).map((edge) => ({
      edge,
      node: library.byId.get(direction === 'upstream' ? edge.from : edge.to),
    })),
  ])), [library, node.id])
  const approvals = useMemo(() => businessChainApprovalChoices(catalog, library, node), [catalog, library, node])
  const approvalBranches = compactReading && node.source.type === 'approval'
    ? neighbors.downstream.map(({ edge }) => edge).filter((edge) => edge.branchLabel)
    : []
  const compactApproval = approvalBranches.length > 0
  const handoffs = catalog.businessChainOverview.relations.filter((relation) => relation.fromChainKey === node.chainKey)
  const context = businessChainNodeContext(library, node.id)
  const related = context.filter((item) => item.id !== node.id)
  const stateNode = {
    ...node,
    machineKeys: [
      ...new Set([
        ...node.machineKeys,
        ...(node.machineKeys.length
          ? []
          : context.flatMap((item) => item.machineKeys)),
      ]),
    ],
  }
  const present = new Set(draft.nodes.map((item) => item.id))
  const processTasks = related.filter(
    (item) => item.processNode && item.type === 'task'
  )
  const follow = onAdd || onInspect
  const inspect = (item) => (
    <Button onClick={() => onInspect(item.id)}>{item.label}</Button>
  )
  const compactInput = compactReading && (runtimePorts || actionEvidence)
    ? nodeHandoffFacts(library, node, runtimePorts, actionEvidence, true)[0] : null
  const evidence = node.atomicEvidence || actionEvidence
  const roles = evidence?.responsibility || node.roleLabels.join('、')
  const inputState = evidence?.preconditions.join('；')
  const approvalObjects = compactApproval
    ? [...new Set(approvalBranches.flatMap((relation) => branchStateTransitions(catalog, relation).map(({ object }) => object)))].join('、')
    : ''
  const inputValue = approvalObjects ? `${compactInput.value}（${approvalObjects}）`
    : runtimePorts && inputState ? inputState : [...new Set([compactInput?.value, inputState].filter(Boolean))].join('；')
  const primaryCondition = node.atomicEvidence?.guards.find(Boolean)
    || (node.source.type === 'human_task' && evidence?.condition === node.definition ? '' : evidence?.condition)
  const summary = [
    roles && { label: runtimePorts || actionEvidence ? '办理岗位' : '关联岗位', value: roles },
    compactInput && { ...compactInput, value: inputValue },
    compactApproval
      ? { label: '关键判断', value: approvalBranches.map(({ branchLabel }) => branchLabel).join(' / ') }
      : primaryCondition && { label: '接入条件', value: primaryCondition },
  ].filter(Boolean)
  const originalFact = compactReading && originalFactReference(library, node)
  const showRelations = (direction) => {
    const details = fullRelations.current
    details.open = true
    details.querySelector(`[data-relation-direction="${direction}"]`)?.focus()
  }
  return (
    <>
      {compactReading ? (
        summary.length ? <WorkbenchFacts aria-label="节点办理总览" layout="rows" className="erp-chain-design__node-summary" items={summary} /> : null
      ) : (
        <BusinessChainNodePorts overview catalog={catalog} library={library} node={node} actionEvidence={actionEvidence} onInspect={follow} />
      )}
      {!compactReading || ['rules', 'related'].includes(tab) ? (
        <p className="erp-chain-design__muted">
          {CHAIN_DESIGN_DOMAINS[node.domain]} · {CHAIN_DESIGN_TYPES[node.type]} ·{' '}
          {node.chainLabel}
        </p>
      ) : null}
      {!onCanvas ? <p className="erp-chain-design__muted">{onAdd ? '当前画布未显示此节点。可按需加入画布或展开上下游。' : '可聚焦此节点查看具体位置和上下游。'}</p> : null}
      {node.definition && ['rules', 'related'].includes(tab) ? <p>{node.definition}</p> : null}
      {node.representedBy ? (
        <p>
          同一动作在流程中的位置：
          <Button onClick={() => follow(node.representedBy)}>
            {library.byId.get(node.representedBy).label}
          </Button>
        </p>
      ) : null}
      {onOpenPurchaseReadback && purchaseChainReceiptContext(node) ? (
        <Button onClick={onOpenPurchaseReadback}>核对同一张收货单</Button>
      ) : null}
      {['rules', 'related'].includes(tab) && node.source.summary ? (
        <p>{node.source.summary}</p>
      ) : null}
      <SlidingTabList
        aria-label="节点信息"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'neighbors', label: '上下游' },
          { value: 'rules', label: '接入规则' },
          { value: 'state', label: '状态' },
          { value: 'related', label: '任务与单据' },
          ...(approvals.length ? [{ value: 'approval', label: '审批' }] : []),
        ]}
      />
      {tab === 'neighbors' ? (
        <div className="erp-chain-design__related">
          {compactApproval ? (
            <ApprovalBranchMap catalog={catalog} library={library} node={node} branches={approvalBranches} onInspect={onInspect} onInspectBranch={onInspectBranch} />
          ) : compactReading ? <NodeHandoffMap node={node} neighbors={neighbors} onInspect={onInspect} onShowRelations={showRelations} /> : null}
          {compactReading && node.splitInto?.length ? <GroupedNodeChoices library={library} node={node} onInspect={follow} /> : null}
          {originalFact ? <Button type="link" size="small" onClick={() => onInspect(originalFact.id)}>回查{originalFact.label}</Button> : null}
          {onExpand && (
            <div className="erp-chain-design__actions">
              <Button onClick={() => onExpand('upstream')}>显示直接上游</Button>
              <Button onClick={() => onExpand('downstream')}>显示直接下游</Button>
            </div>
          )}
          {canvasRelations && <p>画布直接连线 · 上游 {canvasRelations.upstream} 条 · 下游 {canvasRelations.downstream} 条</p>}
          {compactReading ? (
            <details ref={fullRelations}>
              <summary>完整登记关系（{neighbors.upstream.length + neighbors.downstream.length}）</summary>
              <RegisteredNodeNeighbors {...{ library, node, neighbors, present, onExpand, onInspect, onAdd, canvasRelations }} />
            </details>
          ) : <RegisteredNodeNeighbors {...{ library, node, neighbors, present, onExpand, onInspect, onAdd, canvasRelations }} />}
          {!compactReading ? <p className="erp-chain-design__muted">依据完整目录展开，不受画布已加入节点限制；分支分别满足条件。</p> : null}
          {handoffs.length ? (
            <AppSelect
              aria-label="查看一条链路交接"
              placeholder="查看本链的一条交接"
              value={null}
              options={handoffs.map((relation) => ({ value: relation.key, label: relation.label }))}
              onChange={(key) => { if (key) onRelation(handoffs.find((relation) => relation.key === key)) }}
            />
          ) : null}
        </div>
      ) : tab === 'approval' ? (
        <ChainApprovalDetails library={library} choices={approvals} onHighlight={onHighlight} />
      ) : tab === 'state' ? (
        <StatePreview key={node.id} catalog={catalog} node={stateNode} />
      ) : tab === 'related' ? (
        <div className="erp-chain-design__related">
          {processTasks.length ? (
            <section aria-label="具体岗位任务">
              <strong>具体岗位任务</strong>
              {processTasks.map((item) => (
                <div
                  className="erp-chain-design__state-transition"
                  key={item.id}
                >
                  {inspect(item)}
                  <p>{item.chainLabel}</p>
                  {onAdd ? (
                    <Button onClick={() => onAdd(item.id)}>
                      {present.has(item.id) ? '定位任务' : '加入任务节点'}
                    </Button>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}
          {[
            ['关联任务', new Set(['task'])],
            [
              '单据与业务记录',
              new Set(['document', 'master', 'record', 'process']),
            ],
            ['办理步骤', new Set(['business_action', 'system'])],
          ].map(([title, types]) => {
            const items = related.filter(
              (item) => types.has(item.type) && !processTasks.includes(item)
            )
            return items.length ? (
              <section key={title} aria-label={title}>
                <strong>{title}</strong>
                <div className="erp-chain-design__related-items">
                  {items.map((item) => (
                    <React.Fragment key={item.id}>
                      {inspect(item)}
                    </React.Fragment>
                  ))}
                </div>
              </section>
            ) : null
          })}
          {!related.some((item) => item.type === 'task') ? (
            <p>当前步骤没有登记独立协同任务；办理责任与权限请查看接入规则。</p>
          ) : null}
        </div>
      ) : (
        <div className="erp-chain-design__related">
          {purchaseContract ? (
            <section aria-label="节点办理契约">
              <WorkbenchFacts items={[
                { label: '何时由谁触发', value: purchaseContract.trigger },
                { label: '办理对象', value: purchaseContract.scope },
                { label: '业务入口', value: purchaseContract.entry },
                { label: '正式结果与回查', value: purchaseContract.result },
                { label: '拦截与恢复', value: purchaseContract.blocked },
                ...(purchaseContract.command ? [{ label: '整单流程命令', value: purchaseContract.command }] : []),
              ]}
              />
            </section>
          ) : null}
          {runtimePorts ? (
            <details>
              <summary>流程端口标识</summary>
              <WorkbenchFacts items={nodeHandoffFacts(library, node, runtimePorts, actionEvidence)} />
            </details>
          ) : null}
          {!node.steps.length ? (
            <p>
              <strong>办理岗位：</strong>
              {describeDevBusinessChainResponsibility({
                ownerPoolKeys: node.roles,
                mode: node.roles.length ? 'human' : 'system',
              })}
            </p>
          ) : null}
          {node.atomicEvidence ? (
            <ChainDesignEvidence evidence={node.atomicEvidence} summarizedStates={summarizedStates} />
          ) : (
            node.steps.map((step) => (
              <section
                key={step.key}
                className="erp-chain-design__state-transition"
              >
                <strong>{step.label}</strong>
                <ChainDesignEvidence
                  summarizedStates={summarizedStates}
                  evidence={{
                    ...(actionEvidence || describeDevBusinessChainStep(catalog, step)),
                    step,
                    chainLabel: node.chainLabel,
                    guards: step.stateTransitionRefs.flatMap((ref) => {
                      const transition = catalog.flows
                        .find((flow) => flow.key === ref.machineKey)
                        ?.transitions.find(
                          (item) => item.key === ref.transitionKey
                        )
                      return transition?.guard ? [transition.guard] : []
                    }),
                    responsibility: describeDevBusinessChainResponsibility(
                      step.responsibility
                    ),
                  }}
                />
              </section>
            ))
          )}
          {!node.steps.length && !runtimePorts ? (
            <p>
              按该流程节点的已登记上下游办理；当前目录没有单独登记领域动作合同。
            </p>
          ) : null}
        </div>
      )}
    </>
  )
}
