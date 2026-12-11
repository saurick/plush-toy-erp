import React, { useContext, useMemo } from 'react'
import { Button, Dropdown, Tag } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { businessChainRoleLabel } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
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

function StateMeanings({ states, label }) {
  const items = states.map(({ key, label: name, summary }) => ({
    key,
    label: <>{name} <code>{key}</code></>,
    value: summary,
  }))
  return (
    <details className="erp-dev-rule-reference" data-rule-disclosure={label}>
      <summary>{label} · {states.length} 项</summary>
      <WorkbenchFacts items={items} />
    </details>
  )
}

function StateTransitionConditions({ id, catalog, flow, state, stateByKey, transition, onSelectState, onSelectTransition, onClear }) {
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
  const stateLink = (key) => selectionLink(stateByKey.get(key)?.label || key, state?.key === key, () => onSelectState(key))
  const columns = [
    { title: '起始状态', dataIndex: 'from', width: '13%', render: stateLink },
    {
      title: '动作',
      key: 'action',
      width: '18%',
      render: (_, { key, presentation }) => (
        <div className="erp-dev-flow-transition-cell">
          {selectionLink(presentation.actionLabel, transition?.key === key, () => onSelectTransition(key))}
          {presentation.pathKinds.filter(({ label }) => !presentation.actionLabel.includes(label)).map(({ key, label }) => <Tag key={key}>{label}</Tag>)}
        </div>
      ),
    },
    { title: '目标状态', dataIndex: 'to', width: '13%', render: stateLink },
    {
      title: '前置条件',
      key: 'condition',
      render: (_, { guard, presentation }) => (
        <div className="erp-dev-flow-transition-cell">
          <span>{guard || '按对应领域合同校验。'}</span>
          {presentation.condition ? <Text type="secondary">{presentation.condition}</Text> : null}
        </div>
      ),
    },
    {
      title: '办理权限',
      dataIndex: 'permission',
      width: '24%',
      render: (permissions) => (
        <div className="erp-dev-flow-transition-cell">
          {roleNames.length ? <strong>{roleNames.join('、')}</strong> : null}
          {permissions.map((key) => <span key={key}>{PermissionLabel[key]} <code>{key}</code></span>)}
          {permissions.length ? null : <span>按领域规则办理</span>}
        </div>
      ),
    },
  ]
  return (
    <WorkbenchSection
      flat
      title={`精确转换条件 · ${rows.length} 条`}
      actions={state || transition ? <Button type="link" size="small" onClick={onClear}>恢复全部</Button> : <Text type="secondary">全部转换</Text>}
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
  return (
    <div className="erp-dev-flow-view-stack">
      <WorkbenchToolbar className="erp-dev-flow-definition-selector">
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
          onOpenView={onOpenView}
          initialGraphViewport={initialGraphViewport}
          graphViewportRef={graphViewportRef}
          ruleAction={ruleAction}
          onSelectRuleAction={onSelectRuleAction}
        />
      ) : <Empty description="请选择状态对象" />}
    </div>
  )
}

function StateRuleDetail({ catalog, flow, state, transition, onSelectState, onSelectTransition, onOpenView, initialGraphViewport, graphViewportRef, ruleAction, onSelectRuleAction }) {
  const stateByKey = useMemo(
    () => new Map(flow.states.map((item) => [item.key, item])),
    [flow]
  )
  const statePosition = state ? buildDevFlowStateNodeSummary(flow, state).positionLabel : null
  const graph = useMemo(() => buildDevFlowStateRuleGraph(flow), [flow])
  const hasTransitions = flow.transitions.length > 0
  const transitionId = `dev-flow-transitions-${flow.key}`
  const recordRelationship = useMemo(() => buildDevFlowRecordRelationship(flow), [flow])
  const branchPoints = [...Map.groupBy(flow.transitions, ({ from }) => from).values()]
    .filter((paths) => new Set(paths.map(({ to }) => to)).size > 1).length
  const detailed = !recordRelationship && branchPoints > 1
  const related = useMemo(() => buildDevFlowStateRelatedViews(catalog, flow), [catalog, flow])
  const selectState = (key) => onSelectState(key === state?.key ? null : key)
  const selectTransition = (key) => onSelectTransition(key === transition?.key ? null : key)
  const clear = () => state ? onSelectState(null) : onSelectTransition(null)
  const relatedItems = [
    ...related.facts.map((item) => ({ key: `fact:${item.factKey}`, label: `${item.label} · 事实规则`, view: 'facts', patch: { fact: item.factKey } })),
    ...related.chains.map((item) => ({ key: item.key, label: `${item.chainLabel} / ${item.nodeLabel}`, view: 'chain', patch: { chain: item.chainKey, node: item.nodeKey } })),
  ]
  const graphTitle = recordRelationship ? '记录引用关系图' : hasTransitions ? '状态转换图' : '状态分类图'
  const legend = recordRelationship
    ? '箭头表示记录引用；两条记录分别保留。'
    : hasTransitions
      ? `${graph.edges.some((edge) => edge.warning) ? '橙色虚线标出需留意的异常路径。' : ''}实线表示状态转换，虚线表示分支或纠正。贴形蓝色细环表示选中，「焦点」标记指示键盘位置。`
      : '各节点表示已登记的状态分类。'

  return (
    <WorkbenchSection flat className="erp-dev-flow-state-rule" data-selected-flow={flow.key} data-record-reference={recordRelationship ? 'true' : undefined} aria-label={flow.label}>
      <header>
        <div className="erp-dev-rule-heading">
          <h2>{flow.label}</h2>
          <Tag>{recordRelationship ? '不可变记录' : hasTransitions ? '状态流转' : flow.lifecycleRules.length ? '启停规则' : '状态分类'}</Tag>
          {hasTransitions ? (
            <Button type="link" onClick={() => document.getElementById(transitionId)?.focus()}>精确转换条件</Button>
          ) : null}
          {relatedItems.length && onOpenView ? (
            <Dropdown menu={{ items: relatedItems.map(({ key, label }) => ({ key, label })), onClick: ({ key }) => { const item = relatedItems.find((item) => item.key === key); onOpenView(item.view, item.patch, { returnFocusLabel: '关联查看' }) } }}>
              <Button>关联查看</Button>
            </Dropdown>
          ) : null}
        </div>
        <p className="erp-dev-rule-description">
          {recordRelationship ? flow.guard : <>{flow.summary} {flow.guard}</>}
        </p>
      </header>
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
            legend={legend}
          />
        ) : null}
        {recordRelationship ? (
          <WorkbenchSection flat className="erp-dev-rule-record" aria-label="记录与纠正规则">
            <WorkbenchFacts items={[
              { label: '原记录', value: '已过账后继续留存，不能更新或删除。' },
              { label: '纠正方式', value: '另建反向记录并引用原记录；不修改原行状态。' },
              { label: '关联核对', value: '同时保留原记录、反向记录及所属账款的关联。' },
            ]}
            />
          </WorkbenchSection>
        ) : null}
        {state || transition ? (
          <section className="erp-dev-flow-selected-state" aria-live="polite">
            <div>
              <h3>{state?.label || getDevFlowStateTransitionPresentation(flow, transition).actionLabel}</h3>
              <Text type="secondary">
                {state ? statePosition : `${stateByKey.get(transition.from)?.label} → ${stateByKey.get(transition.to)?.label}`}
              </Text>
            </div>
            <div className="erp-dev-flow-selected-state__meaning">
              {state ? <p>{state.summary}</p> : <p>{transition.guard}</p>}
            </div>
            <Button type="link" size="small" onClick={clear}>清除选中</Button>
          </section>
        ) : null}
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
            onClear={clear}
          />
        ) : null}
        <StateMeanings states={flow.states} label="查看全部状态含义" />
        <FlowActionRules flow={flow} stateKey={state?.key || ''} selectedKey={ruleAction} onSelect={onSelectRuleAction} />
        <MasterLifecycleRules flow={flow} selectedKey={ruleAction} onSelect={onSelectRuleAction} />
      </div>
      {flow.dimensions.length > 0 ? (
        <section aria-label="关联状态与结果" className="erp-dev-flow-rule-dimensions">
          {flow.dimensions.map((dimension) => (
            <div key={dimension.key}>
              <h3>{dimension.label}</h3>
              <p>{dimension.states.map((item) => item.label).join(' / ')}</p>
              <Text type="secondary">{dimension.guard}</Text>
              <StateMeanings states={dimension.states} label={`查看${dimension.label}的含义`} />
            </div>
          ))}
        </section>
      ) : null}
      {flow.sourceRefs.length > 0 ? (
        <details className="erp-dev-rule-reference" data-rule-disclosure="规则来源">
          <summary>规则来源 · {flow.sourceRefs.length} 项</summary>
          <ul>{flow.sourceRefs.map((ref) => <li key={ref}><code>{ref}</code></li>)}</ul>
        </details>
      ) : null}
    </WorkbenchSection>
  )
}

export { StateRulesView }
