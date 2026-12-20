import React, { useContext, useMemo, useState } from 'react'
import { ArrowRightOutlined, BranchesOutlined, DownOutlined, FlagOutlined, LoginOutlined } from '@ant-design/icons'
import { Button, Checkbox, Dropdown, Tag } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { businessChainRoleLabel } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { Text } from './FlowStateShared.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
import { FlowActionRules, MasterLifecycleRules } from './FlowRuleTables.jsx'
import { buildStateDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import {
  buildDevFlowStateNodeSummary,
  buildDevFlowRecordRelationship,
  buildDevFlowStateRelatedViews,
  getDevFlowStateTransitionPresentation,
  buildDevFlowStateRuleGraph,
} from '../../pages/devFlowStateRulePresentation.mjs'
import './stateRules.css'

function StateMeanings({ definition, dimension = false, selectedKey, onSelect }) {
  const printing = useContext(FlowDiagramPrintContext)
  const { states } = definition
  const hasPaths = Boolean(definition.transitions?.length)
  const label = dimension ? definition.label : '状态对照'
  const columns = [
    {
      title: dimension ? '分类' : '状态',
      dataIndex: 'label',
      width: '21%',
      render: (name, item) => !onSelect || printing ? name : (
        <Button type="link" size="small" className="erp-dev-flow-transition-link" aria-pressed={item.key === selectedKey} onClick={() => onSelect(item.key)}>
          {name}
        </Button>
      ),
    },
    ...(hasPaths ? [{
      title: '位置',
      key: 'position',
      width: 110,
      render: (_, item) => {
        const { initial, terminal, positionLabel } = buildDevFlowStateNodeSummary(definition, item)
        const Icon = terminal ? FlagOutlined : initial ? LoginOutlined : BranchesOutlined
        return <span className="erp-state-position"><Icon aria-hidden />{positionLabel}</span>
      },
    }] : []),
    { title: '含义', dataIndex: 'summary' },
    { title: '编码', dataIndex: 'key', width: '25%', render: (key) => <code>{key}</code> },
  ]
  return (
    <details className="erp-dev-rule-reference" data-rule-disclosure={label}>
      <summary>
        {label} · {states.length} 项
        {dimension ? <span className="erp-state-categories">{states.map((item) => <Tag key={item.key}>{item.label}</Tag>)}</span> : null}
      </summary>
      {dimension ? <p className="erp-state-boundary">{definition.guard}</p> : null}
      <AppTable
        aria-label={label}
        className="erp-state-meanings"
        size="small"
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: hasPaths ? 640 : 520 }}
        rowKey="key"
        columns={columns}
        dataSource={states}
        onRow={({ key }) => ({ 'data-state-meaning': key, 'data-selected': selectedKey === key || undefined })}
      />
    </details>
  )
}

function StateFocus({ flow, state, transition, stateByKey, onClear }) {
  const summary = state && flow.transitions.length ? buildDevFlowStateNodeSummary(flow, state) : null
  return (
    <span className="erp-dev-flow-selected-state" aria-live="polite">
      {state ? (
        <>
          {summary?.incoming.length > 0 && <span>进入 {summary.incoming.length} <ArrowRightOutlined aria-hidden /></span>}
          <strong>{state.label}</strong>
          {summary && <span>{summary.positionLabel}</span>}
          {summary?.outgoing.length > 0 && <span><ArrowRightOutlined aria-hidden /> 离开 {summary.outgoing.length}</span>}
          {summary?.retained.length > 0 && <span>状态不变 {summary.retained.length}</span>}
        </>
      ) : (
        <>
          {stateByKey.get(transition.from).label}
          <ArrowRightOutlined aria-hidden />
          <strong>{getDevFlowStateTransitionPresentation(flow, transition).actionLabel}</strong>
          <ArrowRightOutlined aria-hidden />
          {stateByKey.get(transition.to).label}
        </>
      )}
      <Button type="link" size="small" onClick={onClear}>{flow.transitions.length ? '恢复全部' : '清除选中'}</Button>
    </span>
  )
}

function StateTransitionConditions({ id, catalog, flow, state, stateByKey, transition, onSelectState, onSelectTransition, focus }) {
  const [showCodes, setShowCodes] = useState(false)
  const printing = useContext(FlowDiagramPrintContext)
  const roleNames = flow.key === 'fact.shipment_finance_release' ? [...new Set(
    catalog.processDefinitions.flatMap(({ nodes }) => nodes
      .filter(({ key, ownerPool }) => key === 'shipment_finance_approval' && ownerPool)
      .map(({ ownerPool }) => businessChainRoleLabel(catalog, ownerPool)))
  )] : []
  const rows = flow.transitions.filter(({ key, from, to }) =>
    transition ? key === transition.key : !state || from === state.key || to === state.key
  ).map((item) => ({
    ...item,
    presentation: getDevFlowStateTransitionPresentation(flow, item),
  }))
  const selectionLink = (label, selected, onClick) => printing ? label : (
    <Button type="link" size="small" className="erp-dev-flow-transition-link" aria-pressed={selected} onClick={onClick}>
      {label}
    </Button>
  )
  const stateLink = (key) => selectionLink(stateByKey.get(key).label, state?.key === key, () => onSelectState(key))
  const columns = [
    { title: '起始状态', dataIndex: 'from', width: '12%', render: stateLink },
    {
      title: '动作',
      key: 'action',
      width: '16%',
      render: (_, { key, presentation }) => (
        <div className="erp-dev-flow-transition-cell">
          {selectionLink(presentation.actionLabel, transition?.key === key, () => onSelectTransition(key))}
          {presentation.pathKinds.filter(({ label }) => !label.split('或').some((word) => presentation.actionLabel.includes(word))).map(({ key, label }) => <Tag key={key}>{label}</Tag>)}
        </div>
      ),
    },
    { title: '目标状态', dataIndex: 'to', width: '12%', render: stateLink },
    {
      title: '前置条件',
      key: 'condition',
      render: (_, { guard, presentation }) => (
        <div className="erp-dev-flow-transition-cell">
          <span>{guard}</span>
          {presentation.condition ? <Text type="secondary">{presentation.condition}</Text> : null}
        </div>
      ),
    },
    {
      title: '办理权限',
      dataIndex: 'permission',
      width: showCodes || printing ? '24%' : '18%',
      render: (permissions) => (
        <div className="erp-dev-flow-transition-cell">
          {roleNames.length ? <strong>{roleNames.join('、')}</strong> : null}
          {permissions.map((key) => <span key={key}>{PermissionLabel[key]}<span hidden={!showCodes && !printing}> <code>{key}</code></span></span>)}
          {permissions.length ? null : <span>按领域规则办理</span>}
        </div>
      ),
    },
  ]
  return (
    <WorkbenchSection
      flat
      title={`精确转换条件 · ${rows.length} 条`}
      actions={focus}
      tools={!printing && rows.some((row) => row.permission.length) ? (
        <Checkbox checked={showCodes} onChange={(event) => setShowCodes(event.target.checked)}>显示权限码</Checkbox>
      ) : null}
      headingLevel={3}
      id={id}
      tabIndex={-1}
      aria-label="精确转换条件"
    >
      <AppTable
        className="erp-dev-flow-transition-table"
        aria-label="状态转换条件"
        size="small"
        rowKey="key"
        columns={columns}
        dataSource={rows}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 530 }}
        locale={{ emptyText: '当前状态没有登记的转换' }}
        onRow={(row) => ({
          'data-transition-key': row.key,
          'data-path-group': row.presentation.groupKey,
          'data-exceptional': row.presentation.isExceptional,
          'data-selected-related': Boolean(state || transition),
        })}
      />
    </WorkbenchSection>
  )
}

function StateRulesView({
  catalog,
  projection,
  flow,
  state,
  transition,
  onSelectFlow,
  onSelectState,
  onSelectTransition,
  onOpenView,
  relatedApprovals = [],
  initialGraphViewport,
  graphViewportRef,
  ruleTools,
  ruleAction,
  onSelectRuleAction,
}) {
  const flows = projection ? projection.flows : catalog.flows
  const scopedCatalog = useMemo(() => ({ ...catalog, flows }), [catalog, flows])
  const options = useMemo(
    () => buildStateDefinitionSelectOptions(scopedCatalog),
    [scopedCatalog]
  )
  const recordRelationship = useMemo(() => flow && buildDevFlowRecordRelationship(flow), [flow])
  const related = useMemo(() => buildDevFlowStateRelatedViews(catalog, flow), [catalog, flow])
  const relatedItems = [
    ...related.facts.map((item) => ({ key: `fact:${item.factKey}`, label: `${item.label} · 事实规则`, view: 'facts', patch: { fact: item.factKey } })),
    ...related.chains.map((item) => ({ key: item.key, label: `${item.chainLabel} / ${item.nodeLabel}`, view: 'chain', patch: { chain: item.chainKey, node: item.nodeKey } })),
  ]
  const transitionId = flow?.transitions.length ? `dev-flow-transitions-${flow.key}` : null
  const selection = state?.label || (flow && transition && getDevFlowStateTransitionPresentation(flow, transition).actionLabel)
  const showRelated = Boolean(flow && relatedItems.length && onOpenView)
  const actions = (transitionId || relatedApprovals.length || showRelated) ? (
    <>
      {transitionId && (
        <Button onClick={() => document.getElementById(transitionId)?.focus()}>精确转换条件</Button>
      )}
      {relatedApprovals.length ? (
        <Dropdown
          menu={{
            items: relatedApprovals.map(({ key, label }) => ({ key, label })),
            onClick: ({ key }) => onOpenView('processes', { process: key }, { returnFocusLabel: '关联审批' }),
          }}
          trigger={['click']}
        >
          <Button aria-label="关联审批">关联审批 · {relatedApprovals.length}</Button>
        </Dropdown>
      ) : null}
      {showRelated && (
        <Dropdown
          menu={{
            items: relatedItems.map(({ key, label }) => ({ key, label })),
            onClick: ({ key }) => {
              const item = relatedItems.find((item) => item.key === key)
              onOpenView(item.view, item.patch, { returnFocusLabel: '关联查看' })
            },
          }}
          trigger={['click', 'hover']}
        >
          <Button>关联查看<DownOutlined aria-hidden /></Button>
        </Dropdown>
      )}
    </>
  ) : null
  return (
    <div
      className="erp-dev-flow-view-stack erp-state-view"
      data-selected-flow={flow?.key}
      data-record-reference={recordRelationship ? 'true' : undefined}
    >
      <WorkbenchToolbar surface className="erp-dev-flow-definition-selector erp-state-command" actions={actions}>
        <DefinitionSelect
          id="dev-flow-state-select"
          label="选择状态对象"
          value={flow?.key}
          selectedLabel={flow?.label}
          groups={options}
          stateObjects
          onChange={onSelectFlow}
        />
        {ruleTools}
        {flow && (
          <div className="erp-state-command__context">
            {selection && <Tag color="processing" aria-live="polite">已选 · {selection}</Tag>}
            <span className="erp-state-boundary">{flow.guard}</span>
            <SupplementalHelp label={flow.label} content={flow.summary} />
          </div>
        )}
      </WorkbenchToolbar>
      {flow ? (
        <StateRuleDetail
          key={flow.key}
          catalog={catalog}
          flow={flow}
          state={state}
          transition={transition}
          onSelectState={onSelectState}
          onSelectTransition={onSelectTransition}
          transitionId={transitionId}
          recordRelationship={recordRelationship}
          initialGraphViewport={initialGraphViewport}
          graphViewportRef={graphViewportRef}
          ruleAction={ruleAction}
          onSelectRuleAction={onSelectRuleAction}
        />
      ) : <Empty description="请选择状态对象" />}
    </div>
  )
}

function StateRuleDetail({ catalog, flow, state, transition, onSelectState, onSelectTransition, transitionId, recordRelationship, initialGraphViewport, graphViewportRef, ruleAction, onSelectRuleAction }) {
  const stateByKey = useMemo(
    () => new Map(flow.states.map((item) => [item.key, item])),
    [flow]
  )
  const printing = useContext(FlowDiagramPrintContext)
  const graph = useMemo(() => buildDevFlowStateRuleGraph(flow), [flow])
  const hasTransitions = flow.transitions.length > 0
  const moves = flow.transitions.filter(({ from, to }) => from !== to)
  const branchPoints = [...Map.groupBy(moves, ({ from }) => from).values()]
    .filter((paths) => new Set(paths.map(({ to }) => to)).size > 1).length
  const detailed = !recordRelationship && (branchPoints > 1 || Boolean(graph.groups))
  const selectState = (key) => onSelectState(key === state?.key ? null : key)
  const selectTransition = (key) => onSelectTransition(key === transition?.key ? null : key)
  const clear = () => state ? onSelectState(null) : onSelectTransition(null)
  const graphTitle = recordRelationship ? '记录引用关系图' : hasTransitions ? '状态转换图' : '状态分类图'
  const legend = recordRelationship ? '原记录与反向记录均保留，按所属账款核对。'
    : hasTransitions ? null : '并列分类'
  const focus = !printing && (state || transition) ? (
    <StateFocus flow={flow} state={state} transition={transition} stateByKey={stateByKey} onClear={clear} />
  ) : null

  return (
    <WorkbenchSection className="erp-dev-flow-state-rule" aria-label={flow.label}>
      {printing && (
        <header className="erp-dev-rule-heading">
          <h2>{flow.label}</h2>
          <span className="erp-state-boundary">{flow.guard}</span>
          <p>{flow.summary}</p>
        </header>
      )}
      <div className="erp-dev-rule-layout">
        {flow.lifecycleRules.length === 0 ? (
          <BusinessFlowDiagram
            relationships
            detailed={detailed}
            title={graphTitle}
            flow={recordRelationship || graph}
            label={`${flow.label}${graphTitle}`}
            selectedKey={state?.key ?? null}
            onSelect={selectState}
            selectedEdgeKey={transition?.key}
            onSelectEdge={hasTransitions ? selectTransition : undefined}
            preserveReadingZoom
            initialReadingViewport={initialGraphViewport}
            readingViewportRef={graphViewportRef}
            connectionScope={hasTransitions && !recordRelationship ? flow.key : undefined}
            legend={legend}
          />
        ) : null}
        {!hasTransitions && focus}
        {hasTransitions ? (
          <StateTransitionConditions
            id={transitionId}
            catalog={catalog}
            flow={flow}
            state={state}
            stateByKey={stateByKey}
            transition={transition}
            onSelectState={selectState}
            onSelectTransition={selectTransition}
            focus={focus}
          />
        ) : null}
        <FlowActionRules flow={flow} stateKey={state?.key || ''} selectedKey={ruleAction} onSelect={onSelectRuleAction} />
        <MasterLifecycleRules flow={flow} selectedKey={ruleAction} onSelect={onSelectRuleAction} />
      </div>
      {flow.dimensions.length > 0 ? (
        <section aria-label="关联状态与结果">
          {flow.dimensions.map((dimension) => <StateMeanings key={dimension.key} definition={dimension} dimension />)}
        </section>
      ) : null}
      <StateMeanings definition={flow} selectedKey={state?.key} onSelect={flow.lifecycleRules.length ? undefined : selectState} />
    </WorkbenchSection>
  )
}

export { StateRulesView }
