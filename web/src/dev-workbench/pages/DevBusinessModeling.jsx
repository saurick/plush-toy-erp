import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Popconfirm, Tag, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import { DevDocumentReferenceLink, DevReadingLink, DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { WorkbenchEmpty, WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import BusinessChainDesignPicker from '../components/flow-state/BusinessChainDesignPicker.jsx'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import { BusinessConnectionRuleDetails } from '../components/flow-state/BusinessConnectionRules.jsx'
import { FlowLink, ownerText } from '../components/flow-state/BusinessNodeFlow.jsx'
import FlowCheckLink from '../components/flow-state/FlowCheckLink.jsx'
import { checkBusinessPath, connectionCaption, nodePortLabels } from '../config/devBusinessComposition.mjs'
import { businessConnectionRules } from '../config/devBusinessConnectionRuleSource.mjs'
import {
  MAX_MODEL_ACTIONS,
  modelAction,
  modelPathIsKnown,
  modelSubprocesses,
  registeredModelReference,
} from '../config/devBusinessModeling.mjs'
import { chainStepAuditURL } from '../config/devBusinessChainVerification.mjs'
import { businessChainNodeSearchText } from '../config/devBusinessChainNodeCatalog.mjs'
import { CUSTOMER_CHAIN_REVIEW_KEYS } from '../config/devCustomerChainReview.mjs'
import { PURCHASE_CHAIN_KEY, purchaseChainNodeContract } from '../config/devPurchaseChainContracts.mjs'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_TESTING_ROUTE,
  devFlowExplorerLibraryURL,
} from '../config/devRoutes.mjs'
import '../styles/dev-business-modeling.css'

const EMPTY_PATH = []

function savedDraft(key, library) {
  const empty = { path: null, selected: null }
  try {
    const value = window.sessionStorage.getItem(key)
    if (value == null) return empty
    const stored = JSON.parse(value)
    if (stored?.path === null || modelPathIsKnown(library, stored?.path)) {
      return {
        path: stored.path,
        selected: Number.isInteger(stored.selected) && stored.selected >= 0 ? stored.selected : null,
      }
    }
  } catch {
    // Preserve the stored bytes when definitions or the stored format no longer resolve.
  }
  return { ...empty, unreadable: true }
}

function NodeDefinitionLink({ id, chain, from, children }) {
  return <FlowLink from={from} to={devFlowExplorerLibraryURL({ chain, node: id })}>{children}</FlowLink>
}

function ModelConnections({ id, edge, composition, from }) {
  const source = composition.get(edge.from)
  const target = composition.get(edge.to)
  const input = target.node.input || nodePortLabels(target)[0]
  const output = source.node.output || nodePortLabels(source)[1]
  const registeredCondition = edge.ruleCheck?.checks.find(({ key }) => key === 'condition')?.value
  const condition = registeredCondition || target.node.definition || target.node.steps[0]?.condition || target.node.atomicEvidence?.guards.join(' ')
  return (
    <WorkbenchSection id={id} title="连线契约" className="erp-modeling__section">
      <div className="erp-modeling__endpoints" aria-live="polite">
        {source.node.label} <span aria-hidden="true">→</span> {target.node.label}
      </div>
      <WorkbenchFacts
        layout="rows"
        items={[
          { label: '关系类型', value: connectionCaption(edge) },
          { label: '上游产出', value: output },
          { label: '下游接收', value: input },
          ...(edge.via && edge.via !== input && edge.via !== output ? [{ label: '交接依据', value: edge.via }] : []),
          { label: '下游办理条件', value: condition || '当前目录没有登记文本条件，请查下游节点规则。' },
        ]}
      />
      <p className="erp-modeling__note">{edge.reason}</p>
      <BusinessConnectionRuleDetails check={edge.ruleCheck} omit={['condition', 'result', 'source', 'target']} />
      <div className="erp-modeling__links">
        <NodeDefinitionLink id={edge.from} chain={source.node.chainKey} from={from}>查看上游定义</NodeDefinitionLink>
        <NodeDefinitionLink id={edge.to} chain={target.node.chainKey} from={from}>查看下游定义</NodeDefinitionLink>
      </div>
    </WorkbenchSection>
  )
}

function ModelPath({ path, check, library, chainKey, selected, onSelect, onEdit, from, title, description, detailId, editing, children }) {
  const matches = check.edges.filter((edge) => edge.matched).length
  const gaps = check.edges.filter(({ ruleCheck }) => ruleCheck?.missing.length).length
  const move = (index, delta) => {
    const next = [...path]
    const neighbor = index + delta
    next[neighbor] = path[index]
    next[index] = path[neighbor]
    onEdit(next)
  }
  const summary = check.issue || `相邻交接静态匹配 ${matches} / ${check.edges.length} 段。`
  return (
    <WorkbenchSection
      title={title}
      className="erp-modeling__section"
      description={description}
    >
      {children}
      {path.length ? (
        <ol className="erp-modeling__path" aria-label="动作引用和连线">
          {path.map((id, i) => {
            const node = library.byId.get(id)
            const edge = check.edges[i]
            const edgeGaps = edge?.ruleCheck?.missing
            const gapId = edgeGaps?.length ? `${detailId}-gap-${i}` : undefined
            const unlisted = check.unlistedJoinInputs.find(({ index }) => index === i)
            const title = `第 ${i + 1} 步 ${node.label}`
            return (
              <li key={i}>
                <div className="erp-modeling__step">
                  <span className="erp-modeling__position" aria-hidden="true">{i + 1}</span>
                  <div className="erp-modeling__step-label">
                    <NodeDefinitionLink id={node.id} chain={node.chainKey} from={from}>{node.label}</NodeDefinitionLink>
                    <small>{ownerText(node)}{node.chainKey !== chainKey && ` · ${node.chainLabel}`}</small>
                    {unlisted && <small className="erp-connection-rule-gap">组合前段未列出 · {unlisted.missing.join('、')}</small>}
                  </div>
                  {editing && (
                    <div className="erp-modeling__edit">
                      <Button type="text" icon={<ArrowUpOutlined />} aria-label={`上移${title}`} title="上移" disabled={!i} onClick={() => move(i, -1)} />
                      <Button type="text" icon={<ArrowDownOutlined />} aria-label={`下移${title}`} title="下移" disabled={i === path.length - 1} onClick={() => move(i, 1)} />
                      <Button type="text" icon={<DeleteOutlined />} aria-label={`移除${title}`} title="移除引用" onClick={() => onEdit(path.filter((_, index) => index !== i))} />
                    </div>
                  )}
                </div>
                {edge && (
                  <button
                    type="button"
                    className="erp-modeling__edge"
                    data-matched={edge.matched}
                    aria-label={`核对第 ${i + 1} 段连线 · ${connectionCaption(edge)}`}
                    aria-pressed={i === selected}
                    aria-controls={detailId}
                    aria-describedby={gapId}
                    onClick={() => onSelect(i)}
                  >
                    <ArrowDownOutlined aria-hidden="true" />
                    <b>{connectionCaption(edge)}</b>
                    {edge.via && <span>{edge.via}</span>}
                    {gapId && <span id={gapId} className="erp-connection-rule-gap">规则缺项 · {edgeGaps.map(({ label }) => label).join('、')}</span>}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      ) : <WorkbenchEmpty title="从已登记动作开始组合" />}
      <p className="erp-modeling__note" role="status">{summary}{gaps > 0 && ` ${gaps} 段登记规则待补齐。`}完整场景、权限、事务与运行结果各自查证。</p>
    </WorkbenchSection>
  )
}

function ModelReuse({ candidate, setCandidate, library, composition, chain, count, onAdd, from }) {
  const groups = useMemo(() => library.chains.flatMap(({ value, label }) => {
    const options = library.nodes.filter((node) => node.chainKey === value && modelAction(library, node.id)).map((node) => ({
      value: node.id,
      label: node.variantLabel ? `${node.label} · ${node.variantLabel}` : node.label,
      keywords: businessChainNodeSearchText(node),
    }))
    return options.length ? [{ key: value, label, options }] : []
  }).sort((a, b) => Number(b.key === chain.key) - Number(a.key === chain.key)), [library, chain.key])
  const entry = composition.get(candidate)
  return (
    <WorkbenchSection
      title="复用标准节点"
      className="erp-modeling__section"
    >
      <div className="erp-modeling__form">
        <AppSelect
          aria-label="查找已登记动作"
          placeholder="按动作、岗位或链路查找"
          showSearch
          allowClear
          value={candidate || undefined}
          options={groups}
          optionFilterProp="keywords"
          onChange={setCandidate}
        />
        <Button
          icon={<PlusOutlined />}
          disabled={!entry || count >= MAX_MODEL_ACTIONS}
          onClick={onAdd}
        >
          追加引用
        </Button>
      </div>
      {entry && (
        <div className="erp-modeling__links">
          <NodeDefinitionLink id={candidate} chain={entry.node.chainKey} from={from}>查看节点定义</NodeDefinitionLink>
          <span className="erp-modeling__note">{entry.uses.length} 处已登记场景或履约引用</span>
        </div>
      )}
      {count >= MAX_MODEL_ACTIONS && <p className="erp-modeling__note">本页已达 {MAX_MODEL_ACTIONS} 个引用，请缩小核对范围。</p>}
    </WorkbenchSection>
  )
}

function sceneURL(chainKey, stage) {
  const query = new URLSearchParams({ scene: chainKey })
  if (stage) query.set('stage', stage)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${query}`
}

function ModelEvidence({ chain, scene, reference, library, from }) {
  const purchase = chain.key === PURCHASE_CHAIN_KEY
  const branches = scene?.branches.filter(({ branch }) => branch.at === reference?.source.key) || []
  const facts = purchase ? [
    { id: 'step:purchase_accepted:posts_fact:purchase_lot', label: '逐行入库' },
    { id: 'step:purchase_lot:creates_fact_draft:purchase_payable_draft', label: '应付前提' },
  ].flatMap(({ id, label }) => {
    const node = library.byId.get(id)
    const contract = node && purchaseChainNodeContract(node)
    return contract ? [{ label, value: `${contract.scope} ${contract.blocked}` }] : []
  }) : []
  return (
    <WorkbenchSection title="异常与证据" className="erp-modeling__section">
      {facts.length > 0 && <WorkbenchFacts layout="rows" items={facts} />}
      {(purchase || branches.length > 0) && (
        <div className="erp-modeling__links">
          {purchase && (
            <>
              <DevDocumentReferenceLink className="erp-dev-reading-link" path="docs/architecture/业务节点驱动规范.md" headingId="node-input-execution-output" fromLabel={from}>
                部分入库与整单确认
              </DevDocumentReferenceLink>
              <FlowLink from={from} to={sceneURL('purchase_quality_disposition')}>采购拒收与补换</FlowLink>
            </>
          )}
          {branches.map((branch) => (
            <FlowLink key={branch.key} from={from} to={sceneURL(chain.key, branch.key)}>{branch.title}</FlowLink>
          ))}
        </div>
      )}
      <div className="erp-modeling__links">
        <FlowLink from={from} to={`${DEV_TESTING_ROUTE}?${new URLSearchParams({ view: 'source-cases', sourceChain: chain.key })}`}>链路用例</FlowLink>
        <DevReadingLink fromLabel={from} to={chainStepAuditURL(chain.key)}>实测与回执</DevReadingLink>
        <FlowCheckLink chainKey={chain.key} fromLabel={from}>按单核对</FlowCheckLink>
      </div>
    </WorkbenchSection>
  )
}

export default function DevBusinessModeling({ title, chain, scene, initialRef, library, composition, onSelectChain }) {
  const detailId = useId()
  const reference = useMemo(() => registeredModelReference(chain, library, scene), [chain, library, scene])
  const storageKey = `plush-workbench:model-draft:${chain.key}`
  const [draft, setDraft] = useState(() => savedDraft(storageKey, library))
  const [persisted, setPersisted] = useState(true)
  const [chosen, setChosen] = useState(undefined)
  const [editing, setEditing] = useState(() => Boolean(initialRef && !draft.unreadable && draft.path?.length !== 0))
  const readingReference = reference && (draft.path === null || (draft.path.length === 0 && !editing))
  const path = (readingReference ? reference.path : draft.path) || EMPTY_PATH
  const candidate = chosen === undefined ? initialRef : chosen
  const check = useMemo(() => checkBusinessPath(library, path, businessConnectionRules), [library, path])
  const firstUnmatched = check.edges.findIndex(({ matched }) => !matched)
  const firstRuleGap = check.edges.findIndex(({ ruleCheck }) => ruleCheck?.missing.length)
  const active = check.edges[draft.selected] ? draft.selected : firstUnmatched >= 0 ? firstUnmatched : Math.max(0, firstRuleGap)
  const processes = useMemo(() => modelSubprocesses(chain, library), [chain, library])
  const from = `${chain.label} · 组合`
  const registeredConfigReview = CUSTOMER_CHAIN_REVIEW_KEYS.includes(chain.key)
  const hasConfiguration = processes.length > 0 || registeredConfigReview
  const configurationParams = new URLSearchParams({ view: 'preflight', section: 'flow' })
  if (registeredConfigReview) configurationParams.set('reviewChain', chain.key)
  const configurationURL = `${DEV_CUSTOMER_CONFIG_ROUTE}?${configurationParams}`
  const edit = (next) => setDraft({ path: next, selected: null })
  const canUseReference = editing && reference && draft.path && JSON.stringify(draft.path) !== JSON.stringify(reference.path)
  const actions = !draft.unreadable ? (
    <>
      {canUseReference && (draft.path.length ? (
        <Popconfirm title="用登记参考替换本页草稿？" okText="替换" cancelText="取消" onConfirm={() => edit(reference.path)}>
          <Button>改用登记参考</Button>
        </Popconfirm>
      ) : (
        <Button onClick={() => edit(reference.path)}>带入登记参考</Button>
      ))}
      <Button type={editing ? 'primary' : 'default'} onClick={() => setEditing(!editing)}>{editing ? '完成编辑' : '编辑草稿'}</Button>
    </>
  ) : null
  useEffect(() => {
    if (draft.unreadable || (draft.path === null && draft.selected === null)) return
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(draft))
    } catch {
      setPersisted(false)
    }
  }, [draft, storageKey])
  return (
    <WorkbenchSection flat className="erp-modeling" aria-label="流程组合与核验">
      <DevPageHeader title={<Typography.Title level={1}>{title}</Typography.Title>} navigation={<BusinessMapViewSwitch value="model" />}>
        <DevReadingReturn />
      </DevPageHeader>
      <WorkbenchToolbar className="erp-flow-explorer__toolbar" role="group" aria-label="建模范围与验证入口" tools={actions}>
        <BusinessChainDesignPicker kind="chain" value={chain.key} groups={library.chainOptionGroups} onChange={onSelectChain} />
      </WorkbenchToolbar>
      {draft.unreadable && <p role="status">原草稿无法读回。可继续核对登记参考，原草稿保留。</p>}
      {!businessConnectionRules.size && <p role="status">连线规则暂不可读，登记缺项尚未核对。</p>}
      <div className="erp-modeling__body">
        <ModelPath
          title={readingReference ? `登记参考 · ${reference.label}` : '本页组合草稿'}
          description={readingReference ? (
            <>
              {reference.scope}{' '}
              <FlowLink from={from} to={sceneURL(chain.key, reference.source.key)}>来源 · {reference.source.title}</FlowLink>
              {draft.path?.length === 0 && <p className="erp-modeling__note">本页已有空草稿。编辑时可继续使用原草稿。</p>}
            </>
          ) : '本标签页保留动作引用和顺序。'}
          detailId={detailId}
          editing={editing}
          from={from}
          path={path}
          check={check}
          chainKey={chain.key}
          selected={active}
          library={library}
          onSelect={(next) => setDraft((previous) => ({ ...previous, selected: next }))}
          onEdit={edit}
        >
          {editing && (
            <ModelReuse
              candidate={candidate}
              setCandidate={(id) => setChosen(id || null)}
              library={library}
              composition={composition}
              chain={chain}
              from={from}
              count={path.length}
              onAdd={() => { edit([...path, candidate]); setChosen(null) }}
            />
          )}
        </ModelPath>
        <div className="erp-modeling__aside">
          {check.edges[active] && <ModelConnections id={detailId} edge={check.edges[active]} composition={composition} from={from} />}
          <ModelEvidence chain={chain} scene={scene} reference={reference} library={library} from={from} />
          {hasConfiguration && (
            <WorkbenchSection title={processes.length ? '正式子流程' : '流程与策略'} className="erp-modeling__section">
              {processes.length > 0 && (
                <ul className="erp-modeling__processes">
                  {processes.map((process) => (
                    <li key={process.key}>
                      <FlowLink from={from} to={`${DEV_BUSINESS_RULES_ROUTE}?${new URLSearchParams({ view: 'processes', chain: chain.key, process: process.key })}`}>
                        {process.label}
                      </FlowLink>
                      <Tag>{process.processVersion}</Tag>
                    </li>
                  ))}
                </ul>
              )}
              <FlowLink from={from} to={configurationURL}>配置与差异</FlowLink>
            </WorkbenchSection>
          )}
        </div>
      </div>
      {!persisted && <p role="status">浏览器无法保存草稿，离开此视图会清除本次修改。</p>}
    </WorkbenchSection>
  )
}
