import React, { useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowDownOutlined, ArrowRightOutlined, BranchesOutlined } from '@ant-design/icons'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import { CHAIN_DESIGN_TYPES } from '../../config/devBusinessChainDesign.mjs'
import {
  businessChainNodeContext,
  businessNodeStatePreview,
  businessChainNeighbors,
} from '../../config/devBusinessChainDesignView.mjs'
import { businessChainApprovalChoices } from '../../config/devBusinessChainReading.mjs'
import { purchaseChainEdgeContract, purchaseChainReceiptContext } from '../../config/devPurchaseChainContracts.mjs'
import { buildDevFlowStateRuleGraph } from '../../pages/devFlowStateRulePresentation.mjs'
import { NodeCheckLink } from './FlowCheckLink.jsx'
import { NodeComposition, NodeRelations, NodeRules } from './BusinessNodeFlow.jsx'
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
  if (actionEvidence) return Object.values(actionPortFacts(node, actionEvidence, compact))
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

function actionPortFacts(node, evidence, compact) {
  const { outcomeKind } = node.source.ports
  const { inputStates = [], outputStates = [], preconditions, results } = evidence
  const reversal = compact && outcomeKind === 'reverses'
  const checks = (compact && !preconditions.length ? inputStates : preconditions).join('；')
  const changes = (reversal && outputStates.length ? outputStates : results).join('；')
  return {
    input: { label: '上游业务输入', value: node.input },
    ...(checks && checks !== node.input ? { before: { label: '前置状态', value: checks } } : {}),
    output: { label: outcomeKind === 'requires' ? '交接对象' : reversal ? '原事实引用' : '业务产出', value: node.output },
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

function GroupedNodeChoices({ library, node, onInspect, diagram = false }) {
  const sequence = node.splitMode === 'sequence'
  return (
    <section aria-label="分组中的独立节点" className={diagram ? 'erp-node-group' : undefined}>
      <strong>{sequence ? '独立办理步骤' : '分支与具体节点'}{diagram && ` · ${node.splitInto.length}`}</strong>
      {diagram ? node.input && <span>业务输入 · {node.input}</span> : (
        <p>
          {sequence
            ? '选择具体步骤查看输入、输出和办理条件。'
            : '按业务来源选择分支，查看各自的输入、输出和办理条件。'}
        </p>
      )}
      {node.splitInto.map((id, index) => {
        const item = library.byId.get(id)
        const inspect = () => onInspect(item.representedBy || id)
        return diagram ? (
          <button key={id} type="button" onClick={inspect}>
            {sequence ? <b>{index + 1}</b> : <BranchesOutlined aria-hidden="true" />}
            <span>
              <strong>{item.label}</strong>
              <span>{item.variantLabel || item.roleLabels.join('、') || item.chainLabel}</span>
            </span>
            <ArrowRightOutlined aria-hidden="true" />
          </button>
        ) : (
          <div key={id}>
            <Button onClick={inspect}>{item.label}</Button>
            <small>{item.variantLabel || item.chainLabel}</small>
          </div>
        )
      })}
    </section>
  )
}

export function BusinessChainNodePorts({ catalog, library, node, onInspect }) {
  const runtimePorts = node.processNode ? node.source.ports : null
  return (
    <section className="erp-chain-design__node-io" aria-label="输入与输出">
      <h4>输入与输出</h4>
      {node.splitInto?.length ? (
        <GroupedNodeChoices library={library} node={node} onInspect={onInspect} />
      ) : <WorkbenchFacts items={nodeHandoffFacts(library, node, runtimePorts, nodeActionEvidence(catalog, node))} />}
    </section>
  )
}

function StatePreview({ catalog, node, context }) {
  const { flows, first, initial, associated } = businessNodeStatePreview(catalog, node, context)
  const [flowKey, setFlowKey] = useState(first?.key)
  const [selected, setSelected] = useState()
  const [edgeKey, setEdgeKey] = useState()
  const flow = flows.find((item) => item.key === flowKey)
  const state = flow && (selected || initial(flow))
  const graph = useMemo(() => {
    if (!flow) return null
    const whole = buildDevFlowStateRuleGraph(flow)
    const edges = whole.edges.filter((item) => item.from === state)
    const shown = new Set([state, ...edges.map((item) => item.to)])
    return { ...whole, nodes: whole.nodes.filter((item) => shown.has(item.key)), edges }
  }, [flow, state])
  if (!graph) return <p>未登记状态对象</p>
  const current = graph.edges.find((edge) => edge.key === edgeKey)
  const selectState = (key) => {
    setSelected(key)
    setEdgeKey(undefined)
  }
  return (
    <div className="erp-chain-design__state-preview">
      <div className="erp-chain-design__state-controls">
        <AppSelect
          aria-label="查看状态对象"
          label={associated ? '关联对象' : '对象'}
          allowClear={false /* 不可清空：状态预览必须指定一个已登记对象。 */}
          value={flow.key}
          options={flows.map(({ key, label }) => ({ value: key, label }))}
          onChange={(key) => {
            setFlowKey(key)
            selectState(undefined)
          }}
        />
        <AppSelect
          aria-label="选择要观察的状态"
          label="预览"
          allowClear={false /* 不可清空：规则预览必须选定一个已登记状态。 */}
          value={state}
          options={flow.states.map((item) => ({ value: item.key, label: item.label }))}
          onChange={selectState}
        />
      </div>
      <BusinessFlowDiagram
        detailed
        relationships
        flow={graph}
        label={`${flow.label}所选状态的后续变化`}
        selectedKey={state}
        selectedEdgeKey={edgeKey}
        onSelect={selectState}
        onSelectEdge={setEdgeKey}
        legend={graph.edges.length ? '点状态看后续，点箭头上的动作查条件' : '无后续转换'}
      />
      {current && (
        <div className="erp-chain-design__state-transition" role="status">
          <strong>{current.label}{current.systemOnly && ' · 系统处理'}</strong>
          <p>{current.guard}</p>
        </div>
      )}
    </div>
  )
}

function RegisteredNodeNeighbors({ library, node, neighbors, onExpand, onInspect, canvasRelations, showContinuation }) {
  return relationDirections.map((direction) => {
    const upstream = direction === 'upstream'
    const edges = neighbors[direction]
    return (
      <section key={direction} aria-label={upstream ? '已登记上游' : '已登记下游'} data-relation-direction={direction} tabIndex={-1}>
        <strong>{canvasRelations ? '已登记' : ''}{upstream ? '上游' : '下游'} · {edges.length}</strong>
        {edges.length ? edges.map(({ edge, node: item }) => {
          const focusKey = JSON.stringify(['registered', direction, item.id])
          const relation = purchaseChainEdgeContract(library, edge)
          const next = showContinuation && !upstream && !edge.dependency && !item.terminal && item.chainKey === node.chainKey
            ? branchSuccessors(library, node.id, item.id) : []
          return (
            <div key={item.id} className="erp-chain-design__state-transition">
              <Button data-handoff-focus={focusKey} onClick={() => onInspect(item.id, focusKey)}>{item.label}</Button>
              {showContinuation && edge.readingLabel && edge.readingLabel !== item.label ? <p>{edge.readingLabel}</p> : null}
              {relation ? <p>{relation.kind}</p> : null}
              <p>{edge.evidence.condition}</p>
              {next.length ? <p>接续 {next.map((target) => target.label).join('、')}</p> : null}
              {onExpand ? (
                <Button
                  size="small"
                  onClick={() => onExpand(direction, item.id)}
                  aria-label={`显示直接关系：${item.label}`}
                >
                  显示关联线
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
  entry,
  node = entry?.node,
  initialTab = 'neighbors',
  initialRule,
  onTabChange,
  canvasRelations,
  onInspect,
  onExpand,
  onRelation,
  onHighlight,
  onCanvas,
  onOpenPurchaseReadback,
  onInspectBranch,
}) {
  const [tab, setTab] = useState(initialTab)
  const fullRelations = useRef(null)
  const compactReading = !entry
  const runtimePorts = node.processNode ? node.source.ports : null
  const actionEvidence = nodeActionEvidence(catalog, node)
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
  const originalFact = originalFactReference(library, node)
  const showRelations = (direction) => {
    const details = fullRelations.current
    details.open = true
    details.querySelector(`[data-relation-direction="${direction}"]`)?.focus()
  }
  const handoffSelect = handoffs.length ? (
    <AppSelect
      aria-label="查看一条链路交接"
      placeholder="查看本链的一条交接"
      value={null}
      options={handoffs.map((relation) => ({ value: relation.key, label: relation.label }))}
      onChange={(key) => { if (key) onRelation(handoffs.find((relation) => relation.key === key)) }}
    />
  ) : null
  const connections = neighbors.upstream.length + neighbors.downstream.length
  const registered = (
    <RegisteredNodeNeighbors showContinuation={Boolean(entry)} {...{ library, node, neighbors, onExpand, onInspect, canvasRelations }} />
  )
  const readback = onOpenPurchaseReadback && purchaseChainReceiptContext(node) ? (
    <Button onClick={onOpenPurchaseReadback}>核对同一张收货单</Button>
  ) : null
  const tabs = (
    <SlidingTabList
      aria-label="节点信息"
      value={tab}
      onChange={(value) => { setTab(value); onTabChange?.(value) }}
      options={[
        { value: 'neighbors', label: entry ? '办理路径' : '上下游' },
        { value: 'rules', label: '接入规则' },
        { value: 'state', label: '状态' },
        { value: 'related', label: '任务与单据' },
        ...(approvals.length ? [{ value: 'approval', label: '审批' }] : []),
      ]}
    />
  )
  return (
    <>
      {compactReading && tab === 'neighbors' && summary.length ? (
        <WorkbenchFacts aria-label="节点办理总览" layout="rows" className="erp-chain-design__node-summary" items={summary} />
      ) : null}
      {compactReading && !onCanvas && tab === 'neighbors' ? <p className="erp-chain-design__muted">可聚焦此节点查看具体位置和上下游。</p> : null}
      {node.representedBy && tab === 'neighbors' ? (
        <p>
          同一动作在流程中的位置：
          <Button onClick={() => onInspect(node.representedBy)}>
            {library.byId.get(node.representedBy).label}
          </Button>
        </p>
      ) : null}
      {compactReading && (
        <div className="erp-chain-design__check-links">
          <NodeCheckLink node={node} onMap />
          {readback}
        </div>
      )}
      {entry ? <div className="erp-node-navigation">{tabs}{readback}</div> : tabs}
      {tab === 'neighbors' && entry ? (
        <NodeComposition
          library={library}
          entry={entry}
          inspect={onInspect}
          facts={actionEvidence && actionPortFacts(node, actionEvidence, true)}
          condition={actionEvidence?.condition}
          originalFact={originalFact}
          handoffSelect={handoffSelect}
        >
          {node.splitInto?.length ? <GroupedNodeChoices diagram library={library} node={node} onInspect={onInspect} /> : null}
        </NodeComposition>
      ) : tab === 'neighbors' ? (
        <div className="erp-chain-design__related">
          {compactApproval ? (
            <ApprovalBranchMap catalog={catalog} library={library} node={node} branches={approvalBranches} onInspect={onInspect} onInspectBranch={onInspectBranch} />
          ) : <NodeHandoffMap node={node} neighbors={neighbors} onInspect={onInspect} onShowRelations={showRelations} />}
          {node.splitInto?.length ? <GroupedNodeChoices library={library} node={node} onInspect={onInspect} /> : null}
          {originalFact ? <Button type="link" size="small" onClick={() => onInspect(originalFact.id)}>回查{originalFact.label}</Button> : null}
          {onExpand && (
            <div className="erp-chain-design__actions">
              <Button onClick={() => onExpand('upstream')}>显示直接上游</Button>
              <Button onClick={() => onExpand('downstream')}>显示直接下游</Button>
            </div>
          )}
          {canvasRelations && <p>画布直接连线 · 上游 {canvasRelations.upstream} 条 · 下游 {canvasRelations.downstream} 条</p>}
          <details ref={fullRelations}>
            <summary>完整登记关系（{connections}）</summary>
            {registered}
          </details>
          {handoffSelect}
        </div>
      ) : tab === 'approval' ? (
        <ChainApprovalDetails library={library} choices={approvals} onHighlight={onHighlight} />
      ) : tab === 'state' ? (
        <StatePreview key={node.id} catalog={catalog} node={node} context={context} />
      ) : tab === 'related' ? (
        <NodeRelations library={library} node={node} context={context} inspect={onInspect} />
      ) : (
        <>
          <NodeRules library={library} catalog={catalog} node={node} initialRule={initialRule} directory={Boolean(entry)} connections={connections}>
            {registered}
          </NodeRules>
          {runtimePorts ? (
            <details>
              <summary>流程端口标识</summary>
              <WorkbenchFacts items={nodeHandoffFacts(library, node, runtimePorts, actionEvidence)} />
            </details>
          ) : null}
        </>
      )}
    </>
  )
}
