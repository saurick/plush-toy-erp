import React, { useState } from 'react'
import { Button } from 'antd'
import {
  ArrowRightOutlined,
  BranchesOutlined,
  CheckCircleOutlined,
  FileTextOutlined,
  FlagOutlined,
  LinkOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
} from '@ant-design/icons'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import BusinessStepFlow from '@/common/components/diagram/BusinessStepFlow.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import {
  CHAIN_DESIGN_DOMAINS,
  CHAIN_DESIGN_TYPES,
} from '../../config/devBusinessChainDesign.mjs'
import {
  connectionCaption,
  businessNodeRules,
  inspectConnection,
  nodePortLabels,
} from '../../config/devBusinessComposition.mjs'
import {
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
} from '../../config/devRoutes.mjs'
import { describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from '../../config/devBusinessChainProjection.mjs'
import { businessNodeRelations } from '../../config/devBusinessChainDesignView.mjs'
import { purchaseChainNodeContract } from '../../config/devPurchaseChainContracts.mjs'
import { nodeAliases } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { BusinessConnectionRuleDetails } from './BusinessConnectionRules.jsx'
import { businessConnectionRules } from '../../config/devBusinessConnectionRuleSource.mjs'
import './businessNodeFlow.css'

export const ownerText = (node) =>
  node.type === 'system'
    ? '系统处理'
    : node.roleLabels.join('、') ||
      (node.type === 'business_action' ? '岗位待核对' : '按关联动作查看岗位')

export function FlowLink({ to, from = '标准节点库', children, ...props }) {
  return (
    <DevReadingLink
      to={to}
      fromLabel={from}
      directoryDestination={(href) => href === to}
      {...props}
    >
      {children}
    </DevReadingLink>
  )
}

export function NodeFlow({ node, row, ports, role }) {
  const [input, output] = ports
  const reference =
    row?.required ?? node?.source.ports?.outcomeKind === 'requires'
  const type = node?.type || 'business_action'
  return (
    <BusinessStepFlow
      input={input}
      inputLabel={row?.exception ? '对应工序' : '业务输入'}
      action={row?.label || node.label}
      domain={node?.domain}
      type={type}
      typeLabel={row?.stageKey ? '履约工序' : CHAIN_DESIGN_TYPES[type]}
      role={role}
      result={output}
      resultLabel={row?.stageKey
        ? '工序结果'
        : reference
          ? '交接对象'
          : node?.splitInto
            ? '分组内容'
            : !node?.input && !node?.processNode
              ? '下游关系'
              : '办理结果'}
      reference={reference}
    />
  )
}

export function NodeCard({ entry, buttonId, label, open, locate }) {
  const { node, uses } = entry
  const [input, output] = nodePortLabels(entry)
  return (
    <article
      className="erp-node-card"
      style={diagramDomainStyle(node.domain)}
      data-node-directory-card={node.id}
    >
      <button type="button" id={buttonId} aria-label={label} onClick={open}>
        <span className="erp-node-card__type">
          <DiagramNodeIcon type={node.type} />{' '}
          {CHAIN_DESIGN_DOMAINS[node.domain]} · {CHAIN_DESIGN_TYPES[node.type]}
          {uses.length > 0 && (
            <span>
              <BranchesOutlined /> {uses.length} 处引用
            </span>
          )}
        </span>
        <strong>{node.label}</strong>
        <span className="erp-node-card__ports">
          <span>{input}</span>
          <ArrowRightOutlined
            aria-label={
              node.source.ports?.outcomeKind === 'requires' ? '依赖' : '关联'
            }
          />
          <span>
            {node.source.ports?.outcomeKind === 'requires' && '需核对 · '}
            {output}
          </span>
        </span>
        <span>{ownerText(node)}</span>
      </button>
      <footer>
        <span>{node.variantLabel || node.chainLabel}</span>
        {locate}
      </footer>
    </article>
  )
}

// A state belongs to its registered object. Split commands already carry their own scoped evidence.
function RuleStates({ catalog, refs, values }) {
  if (!refs?.length) {
    return values?.map((text) => <span className="erp-rule-state" key={text}>{text}</span>)
  }
  const states = Object.groupBy(refs, (ref) => ref.machineKey)
  return Object.entries(states).map(([key, items]) => {
    const flow = catalog.flows.find((item) => item.key === key)
    const labels = items.map((ref) => flow.states.find((state) => state.key === ref.stateKey).label)
    return (
      <span className="erp-rule-state" key={key}>
        {flow.label} <b className="erp-rule-state__value">{[...new Set(labels)].join(' / ')}</b>
      </span>
    )
  })
}

function RuleOutcome({ title, blocked = false, reference = false, children }) {
  const Icon = blocked ? StopOutlined : reference ? LinkOutlined : CheckCircleOutlined
  return (
    <section className="erp-rule-flow__branch" data-blocked={blocked || undefined} data-reference={reference || undefined} aria-label={title}>
      <h4><Icon /> {title}</h4>
      {children}
    </section>
  )
}

function RuleDiagram({ catalog, library, node, step, evidence, contract }) {
  const refs = node.atomicEvidence ? null : step
  const before = evidence.inputStates?.length ? evidence.inputStates : evidence.preconditions
  const after = evidence.outputStates?.length ? evidence.outputStates : evidence.results
  const outcome = node.source.ports?.outcomeKind
  const reference = outcome === 'requires' || outcome === 'reverses'
  const ports = node.processNode && node.source.ports
  const source = node.input || (ports && ports.input.kind === 'business_source' ? '来源单据' : '上游办理结果')
  const task = ports && node.type === 'task'
  const trigger = task ? '' : contract?.trigger || evidence.condition
  const result = contract?.result || (!after?.length && node.output)
  const exits = task ? ports.outputs.map(({ to }) => {
    const target = library.byId.get(`process:${node.chainKey}:${node.processNode.definitionKey}:${to}`)
    const edge = library.byPair.get(JSON.stringify([node.id, target.id]))
    return { target, title: edge?.branchLabel || '下一步' }
  }) : []
  return (
    <section className="erp-rule-flow" aria-label="接入规则图" style={diagramDomainStyle(node.domain)}>
      <div className="erp-rule-flow__input" aria-label="触发条件">
        <FileTextOutlined aria-hidden="true" />
        {trigger && <strong>{trigger}</strong>}
        {before?.length || refs?.preconditionStateRefs?.length ? (
          <RuleStates catalog={catalog} refs={refs?.preconditionStateRefs} values={before} />
        ) : !trigger || ports ? <span>{source}</span> : null}
      </div>
      <div className="erp-rule-flow__stem" aria-hidden="true" />
      <div className="erp-rule-flow__action">
        <DiagramNodeIcon type={node.type} />
        <div className="erp-rule-flow__owner">
          <strong>{node.label}</strong>
          <span>{evidence.responsibility}</span>
        </div>
      </div>
      <div className="erp-rule-flow__outcomes">
        {exits.length ? exits.map(({ target, title }) => (
          <RuleOutcome key={target.id} title={title} blocked={target.rejectionCommand}>
            <strong>{target.label}</strong>
          </RuleOutcome>
        )) : (
          <RuleOutcome
            title={outcome === 'requires' ? '交接对象' : outcome === 'reverses' ? '原事实引用' : '办理结果'}
            reference={reference}
          >
            {reference && node.output && <strong>{node.output}</strong>}
            <RuleStates catalog={catalog} refs={refs?.resultStateRefs} values={after} />
            {result && !reference && <span>{result}</span>}
            {!result && !after?.length && !reference && !refs?.resultStateRefs?.length && (
              <span>{node.terminal ? '本次结束' : '按登记的下游核对'}</span>
            )}
          </RuleOutcome>
        )}
        {contract?.blocked && (
          <RuleOutcome title="拦截与恢复" blocked>
            <span>{contract.blocked}</span>
          </RuleOutcome>
        )}
      </div>
    </section>
  )
}

export function NodeRules({ catalog, library, node, initialRule, directory, connections, children }) {
  const registered = businessNodeRules(node)
  const [panel, setPanel] = useState('')
  const [key, setKey] = useState(initialRule)
  const step = node.steps.find((item) => item.key === key) || node.steps[0]
  const chooseAction = !node.atomicEvidence && node.steps.length > 1
  const rules = chooseAction
    ? registered.filter((rule) => step.verificationRuleIds.includes(rule.id))
    : registered
  const action = node.atomicEvidence ? node : library.byId.get(`step:${step.key}`)
  const contract = action.processNode ? null : purchaseChainNodeContract(action)
  const evidence = node.atomicEvidence || {
    ...describeDevBusinessChainStep(catalog, step),
    responsibility: describeDevBusinessChainResponsibility(step.responsibility),
    guards: step.stateTransitionRefs.map((ref) => ref.guard).filter(Boolean),
  }
  const verification = directory && library.chainDefinitions.get(node.chainKey).steps
    .find((item) => node.atomicEvidence ? `step:${item.key}` === (node.parentId || node.id) : item.key === step.key)
  const toggle = (value, label, icon) => (
    <Button
      icon={icon}
      size="small"
      type={panel === value ? 'primary' : 'text'}
      aria-expanded={panel === value}
      onClick={() => setPanel(panel === value ? '' : value)}
    >
      {label}
    </Button>
  )
  const checks = [...new Set([
    (contract || action.processNode) && evidence.condition,
    ...(action.processNode && action.type === 'task' ? evidence.results : []),
    ...evidence.guards,
    node.source.summary,
    node.definition !== evidence.condition && node.definition,
  ].filter(Boolean))]
  const tests = rules.reduce((n, rule) => n + rule.tests.length, 0)
  const interfaces = [...new Set((step.actionRefs || []).filter(({ kind }) => kind === 'application_rpc').map(({ key }) => key))]
  const implementations = [...new Set((step.actionRefs || [])
    .filter(({ kind, key }) => ['chain_relation', 'process_node'].includes(kind) && /^\w+Usecase\.\w+$/u.test(key))
    .map(({ key }) => key))]
  return (
    <div className="erp-node-rules">
      {chooseAction && (
        <AppSelect
          aria-label="选择关联动作"
          allowClear={false /* 不可清空：一次只核对一个登记动作。 */}
          options={node.steps.map((item) => ({ value: item.key, label: item.label }))}
          value={step.key}
          onChange={setKey}
        />
      )}
      <RuleDiagram
        catalog={catalog}
        library={library}
        node={action}
        step={step}
        evidence={evidence}
        contract={contract}
      />
      <div className="erp-node-rules__tools">
        {toggle('rules', rules.length ? `${rules.length} 条规则 · ${tests} 项用例` : '办理依据', <SafetyCertificateOutlined />)}
        {connections > 0 && toggle('links', `交接条件 · ${connections}`, <BranchesOutlined />)}
        {verification && (
          <DevReadingLink
            fromLabel="标准节点库"
            captureSourceContext={() => ({ rulesFor: node.id, ruleStep: step?.key })}
            to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: node.chainKey, step: verification.key })}`}
          >
            {node.parentId ? '所属步骤的规则与验证' : '规则与验证'}
          </DevReadingLink>
        )}
      </div>
      {panel === 'links' && children}
      {panel === 'rules' && (
        <section aria-label="办理依据" className="erp-node-rules__checks">
          {contract && (
            <section aria-label="节点办理契约">
              <WorkbenchFacts items={[
                { label: '办理对象', value: contract.scope },
                { label: '业务入口', value: contract.entry },
                ...(contract.command ? [{ label: '整单流程命令', value: contract.command }] : []),
              ]}
              />
            </section>
          )}
          {directory && (interfaces.length > 0 || implementations.length > 0) && (
            <WorkbenchFacts
              aria-label="登记入口与领域实现"
              layout="rows"
              items={[
                ...interfaces.map((rpc) => ({
                  key: rpc,
                  label: node.parentId ? '所属步骤接口' : '正式接口',
                  value: (
                    <FlowLink to={`${DEV_INTEGRATION_ROUTE}?${new URLSearchParams({ rpc })}`}>{rpc}</FlowLink>
                  ),
                })),
                ...implementations.map((name) => ({
                  key: name,
                  label: node.parentId ? '所属步骤实现' : '领域实现',
                  value: <code>{name}</code>,
                })),
              ]}
            />
          )}
          {checks.map((text) => <div key={text}>{text}</div>)}
          {rules.map((rule) => (
            <details key={rule.id}>
              <summary>{rule.label}</summary>
              <div>{rule.standard}</div>
            </details>
          ))}
          <span>依据：{evidence.chainLabel || node.chainLabel} · {evidence.label}</span>
        </section>
      )}
    </div>
  )
}

function NodeBranches({ library, entry, upstream, port, candidate, choose }) {
  const { node } = entry
  const edges = upstream ? entry.incoming : entry.outgoing
  const title = upstream ? '上游' : '下游'
  const empty = upstream
    ? node.entry ? '链路起点' : '未登记上游'
    : node.terminal ? '本次终止' : '未登记下游'
  return (
    <section className="erp-node-map__side" aria-label={upstream ? '查看上游' : '核对下游'}>
      <header>{title} <b>{edges.length}</b></header>
      <div className="erp-node-map__branches">
        {!edges.length && <span className="erp-node-map__empty">{empty}</span>}
        {edges.map((edge, index) => {
          const peer = library.byId.get(upstream ? edge.from : edge.to)
          const meaning = peer.id === port?.id ? port.label
            : node.source.layer && edge.kind === 'reference' ? (upstream ? '形成此对象' : '使用或引用此对象')
              : node.source.layer && upstream && edge.kind === 'dependency' ? '引用此对象' : ''
          const caption = meaning && edge.kind === 'reference' && !edge.branch ? meaning : connectionCaption(edge)
          // Equal grid tracks keep each curve at the button midpoint even when a label wraps.
          const y = ((index + 0.5) * 100) / edges.length
          const Icon = edge.kind === 'blocked' ? StopOutlined : edge.matched ? CheckCircleOutlined : LinkOutlined
          return (
            <div
              key={peer.id}
              className="erp-node-map__branch"
              data-kind={edge.kind}
              data-matched={edge.matched}
              data-exception={edge.branch && peer.exception ? true : undefined}
            >
              <svg aria-hidden="true" viewBox="0 0 40 100" preserveAspectRatio="none">
                <path
                  vectorEffect="non-scaling-stroke"
                  d={upstream ? `M0 ${y} C18 ${y} 16 50 32 50 H40` : `M0 50 C18 50 16 ${y} 32 ${y} H40`}
                />
              </svg>
              <button
                type="button"
                aria-label={[`${upstream ? '查看上游' : '核对下游'} ${peer.label}`, meaning, connectionCaption(edge)].filter(Boolean).join(' ')}
                aria-pressed={upstream ? undefined : candidate === peer.id}
                onClick={() => choose(peer.id)}
              >
                <strong className="erp-node-map__peer"><DiagramNodeIcon type={peer.type} /> {peer.label}</strong>
                <span className="erp-node-map__caption"><Icon aria-hidden="true" /> {caption}</span>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function NodeMap({ library, entry, inspect, candidate, setCandidate, input, output }) {
  const { node } = entry
  const role = node.atomicEvidence?.responsibility || ownerText(node)
  return (
    <div className="erp-node-map" role="group" aria-label="输入、办理与结果">
      <NodeBranches library={library} entry={entry} port={input} upstream choose={inspect} />
      <div className="erp-node-map__core" aria-current="true" data-receives={entry.incoming.some((edge) => edge.matched)}>
        <DiagramNodeIcon type={node.type} />
        <strong className="erp-node-map__name">{node.label}</strong>
        <span className="erp-node-map__role">{role}</span>
      </div>
      <NodeBranches library={library} entry={entry} port={output} candidate={candidate} choose={setCandidate} />
    </div>
  )
}

function ConnectionCheck({ library, node, candidate, setCandidate, inspect, handoffSelect }) {
  const target = library.byId.get(candidate)
  const result = target && inspectConnection(library, node.id, candidate, undefined, businessConnectionRules)
  const options = library.entries.flatMap(({ nodes }) =>
    nodes.map((other) => ({
      value: other.id,
      label: [other.label, other.variantLabel || other.chainLabel].join(' · '),
      title: other.label,
    }))
  )
  return (
    <section aria-label="核对节点连线" className="erp-node-check">
      <div className="erp-node-check__tools">
        <AppSelect
          aria-label="选择下游核对连线"
          placeholder="选择下游核对接续"
          showSearch
          allowClear
          optionFilterProp="label"
          optionLabelProp="title"
          value={candidate}
          options={options}
          onChange={setCandidate}
        />
        {handoffSelect}
      </div>
      {result && (
        <div className="erp-node-check__decision" role="status" data-kind={result.kind}>
          <strong>
            <b>{connectionCaption(result)}</b> {result.via}
          </strong>
          <div>{result.reason}</div>
          {target.definition && !result.ruleCheck && <div>接收条件 · {target.definition}</div>}
          {target !== node && (
            <Button type="link" size="small" onClick={() => inspect(candidate)}>
              查看此节点 <RightOutlined />
            </Button>
          )}
        </div>
      )}
      <BusinessConnectionRuleDetails check={result?.ruleCheck} />
    </section>
  )
}

function NodeReferences({ uses }) {
  if (!uses.length) return null
  return (
    <section className="erp-node-references" aria-label="场景与履约引用">
      <strong className="erp-node-references__heading">场景与履约引用 · {uses.length} 处</strong>
      {uses.map(({ scene, stage, at, fulfillment, substep, action, label }) => {
        const href = scene
          ? `${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ scene, stage, at })}`
          : `${DEV_STATUS_FLOWS_ROUTE}?${new URLSearchParams({ view: 'chain', flow_stage: fulfillment, ...(substep && { flow_substep: substep }), flow_action: action })}`
        return (
          <FlowLink key={href} to={href} aria-label={label} underline={false}>
            <span className="erp-node-references__type">{scene ? '场景' : '履约'}</span>
            <span>{label}</span>
            <RightOutlined aria-hidden="true" />
          </FlowLink>
        )
      })}
    </section>
  )
}

export function NodeComposition({ library, entry, inspect, facts, condition, originalFact, handoffSelect, children }) {
  const { node, incoming, outgoing, uses } = entry
  const [candidate, setCandidate] = useState()
  const aliases = nodeAliases(node)
  // A split action can have a document-specific node for the same registered port.
  const linkedPort = (side, peers) => {
    const fact = facts[side]
    const port = node.source.ports[side]
    const peer = peers.find((item) => item.source.key === port.objectKey && item.label === fact.value)
    return peer && { id: peer.id, label: fact.label }
  }
  const input = facts && linkedPort('input', incoming.map(({ from }) => library.byId.get(from)))
  const output = facts && linkedPort('output', outgoing.map(({ to }) => library.byId.get(to)))
  const inputs = facts ? [!input && facts.input, facts.before].filter(Boolean) : []
  const outputs = facts ? [!output && facts.output, facts.after].filter(Boolean) : []
  const conditions = [...new Set([node.definition, condition].filter(Boolean))]
  return (
    <section className="erp-node-profile" aria-label="输入与输出" style={diagramDomainStyle(node.domain)}>
      <div className="erp-node-profile__source">
        {[...new Set([CHAIN_DESIGN_DOMAINS[node.domain], node.chainLabel, node.variantLabel].filter(Boolean))].join(' · ')}
        {aliases.length > 0 && <span>常用说法 {aliases.join('、')}</span>}
      </div>
      <div className="erp-node-profile__diagram">
        {children || (
          <NodeMap {...{ library, entry, inspect, candidate, setCandidate, input, output }} />
        )}
        {inputs.length || outputs.length ? (
          <div className="erp-node-profile__states">
            {inputs.length > 0 && <WorkbenchFacts items={inputs} />}
            {inputs.length > 0 && outputs.length > 0 && <ArrowRightOutlined aria-hidden="true" />}
            {outputs.length > 0 && <WorkbenchFacts items={outputs} />}
          </div>
        ) : null}
        {conditions.map((text) => (
          <div key={text} className="erp-node-profile__guard">
            <SafetyCertificateOutlined aria-label="接入条件" /> {text}
          </div>
        ))}
        {originalFact && (
          <Button type="link" size="small" onClick={() => inspect(originalFact.id)}>回查{originalFact.label}</Button>
        )}
      </div>
      {!node.splitInto ? (
        <ConnectionCheck {...{ library, node, candidate, setCandidate, inspect, handoffSelect }} />
      ) : handoffSelect}
      <NodeReferences uses={uses} />
    </section>
  )
}

function relationTone(edge) {
  if (!edge) return undefined
  if (edge.dependency) return 'reference'
  if (edge.kind === 'exception' || edge.kind === 'correction') return edge.kind
  return edge.branchLabel ? 'branch' : undefined
}

function RelationCard({ library, item, current, inspect, disambiguate }) {
  const { node, aliases, edge } = item
  const tone = relationTone(edge)
  const type = CHAIN_DESIGN_TYPES[node.type]
  const task = node.type === 'task'
  const owner = task || node.type === 'business_action' ? node.roleLabels.join('、') : ''
  const caption = current ? `当前${task ? '任务' : type}` : owner || type
  const object = ['document', 'master', 'record'].includes(node.type)
  const relation = edge?.branchLabel || (edge?.dependency ? '前置依赖'
    : edge?.kind === 'correction' ? '过账后纠正' : edge?.kind === 'exception' ? '异常与回接'
      : edge && object ? (edge.from === node.id ? '来源' : '产出') : '')
  const Tag = current ? 'div' : 'button'
  const variant = disambiguate && (node.variantLabel || node.chainLabel)
  return (
    <div className="erp-node-relations__item" data-tone={tone} data-object={node.type}>
      <Tag
        className="erp-node-relations__card"
        data-related-node={node.id}
        aria-current={current ? 'true' : undefined}
        {...(!current && {
          type: 'button',
          'aria-label': variant ? `${node.label}（${variant}）` : node.label,
          onClick: () => inspect(node.id),
        })}
      >
        <span className="erp-node-relations__glyph"><DiagramNodeIcon type={node.type} /></span>
        <span className="erp-node-relations__label">
          <strong>{node.label}</strong>
          <span className="erp-node-relations__meta">
            {relation && <b className="erp-node-relations__condition">{relation}</b>}
            {caption}{current && owner ? ` · ${owner}` : ''}
          </span>
          {variant && <span className="erp-node-relations__variant">{variant}</span>}
        </span>
      </Tag>
      {aliases.map((alias) => {
        const source = library.byId.get(alias.parentId)
        const label = alias.label !== node.label ? alias.label : source?.label || `${alias.label} · ${alias.input}`
        return (
          <button
            key={alias.id}
            type="button"
            className="erp-node-relations__alias"
            data-related-node={alias.id}
            onClick={() => inspect(alias.id)}
          >
            <LinkOutlined aria-label="对应步骤" /> {label}
          </button>
        )
      })}
    </div>
  )
}

// Each wire spans one grid gap. Its end points use the same equal tracks as the cards.
function RelationWires({ row, upstream }) {
  const firstArrow = row.findIndex(({ edge }) => !edge.dependency)
  return (
    <div className="erp-node-relations__wires" aria-hidden="true">
      {row.map(({ node, edge }, index) => {
        const slot = 100 * (index + 0.5) / row.length
        const [from, to] = upstream ? [slot, 50] : [50, slot]
        return (
          <div key={node.id} data-tone={relationTone(edge)}>
            <svg className="erp-node-relations__wire" viewBox="0 0 100 36" preserveAspectRatio="none">
              <path
                d={`M${from} 0 V4 C${from} 24 ${to} 12 ${to} 31 V36`}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {!edge.dependency && (!upstream || index === firstArrow) && <i style={{ left: `${to}%` }} />}
          </div>
        )
      })}
    </div>
  )
}

export function NodeRelations({ library, node, context, inspect }) {
  const { before, above, current, below, after, related } = businessNodeRelations(library, node, context)
  const [category, setCategory] = useState()
  const group = related.find((item) => item.category === category) || related[0]
  const card = (item) => (
    <RelationCard
      key={item.node.id}
      library={library}
      item={item}
      inspect={inspect}
      current={item === current}
      disambiguate={context.some((other) => other.id !== item.node.id && other.label === item.node.label)}
    />
  )
  const layer = (row, upstream) => row.length > 0 && (
    <div className="erp-node-relations__level" data-side={upstream ? 'upstream' : 'downstream'} data-count={row.length}>
      <div className="erp-node-relations__row">
        {row.map((item) => item.next || item.end ? (
          <div className="erp-node-relations__branch" key={item.node.id}>
            {card(item)}
            {item.next?.map((next) => (
              <React.Fragment key={next.node.id}>
                <RelationWires row={[next]} upstream={false} />
                {card(next)}
              </React.Fragment>
            ))}
            {item.end && (
              <>
                <RelationWires row={[item]} upstream={false} />
                <span className="erp-node-relations__end"><FlagOutlined /> {item.end}</span>
              </>
            )}
          </div>
        ) : card(item))}
      </div>
      <RelationWires row={row} upstream={upstream} />
    </div>
  )
  return (
    <section className="erp-node-relations" aria-label="任务与单据关系图" style={diagramDomainStyle(node.domain)}>
      <div className="erp-node-relations__map">
        {layer(before, true)}
        {layer(above, true)}
        {card(current)}
        {layer(below, false)}
        {layer(after, false)}
      </div>
      {group && (
        <section className="erp-node-relations__more" aria-label="其他关联">
          <h4><LinkOutlined /> 其他关联{related.length === 1 && ` · ${group.label} ${group.items.length}`}</h4>
          {related.length > 1 && (
            <SlidingTabList
              aria-label="其他关联分类"
              value={group.category}
              options={related.map(({ label, category: value, items }) => ({ value, label: `${label} · ${items.length}` }))}
              onChange={setCategory}
            />
          )}
          <div className="erp-node-relations__directory" role="group" aria-label={group.label}>{group.items.map(card)}</div>
        </section>
      )}
    </section>
  )
}
