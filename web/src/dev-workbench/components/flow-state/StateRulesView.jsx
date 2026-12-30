import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRightOutlined, BranchesOutlined, DownOutlined, FlagOutlined, LayoutOutlined, LoginOutlined } from '@ant-design/icons'
import { Checkbox, Dropdown, Tag } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { businessChainRoleLabel } from '../../config/devBusinessChainNodeCatalog.mjs'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { Text } from './FlowStateShared.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'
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

function StateMeanings({ definition, dimension = false, selectedKey, onSelect, compact }) {
  const { states } = definition
  const hasPaths = Boolean(definition.transitions?.length)
  const label = dimension ? definition.label : '状态对照'
  const position = (item) => {
    const { initial, terminal, positionLabel } = buildDevFlowStateNodeSummary(definition, item)
    const Icon = terminal ? FlagOutlined : initial ? LoginOutlined : BranchesOutlined
    return <span className="erp-state-position"><Icon aria-hidden />{positionLabel}</span>
  }
  const columns = compact ? [
    {
      title: dimension ? '分类' : '状态',
      key: 'state',
      width: '36%',
      render: (_, item) => <div className="erp-dev-flow-transition-cell"><span>{item.label}</span>{hasPaths && position(item)}</div>,
    },
    {
      title: '含义与编码',
      key: 'meaning',
      render: (_, item) => <div className="erp-dev-flow-transition-cell"><span>{item.summary}</span><code>{item.key}</code></div>,
    },
  ] : [
    {
      title: dimension ? '分类' : '状态',
      dataIndex: 'label',
      width: '21%',
    },
    ...(hasPaths ? [{
      title: '位置',
      key: 'position',
      width: 110,
      render: (_, item) => position(item),
    }] : []),
    { title: '含义', dataIndex: 'summary' },
    { title: '编码', dataIndex: 'key', width: '25%', render: (key) => <code>{key}</code> },
  ]
  return (
    <section data-reading-group className="erp-dev-rule-reference">
      <h3>
        {label} · {states.length} 项
      </h3>
      {dimension ? <p className="erp-state-boundary">{definition.guard}</p> : null}
      <AppTable
        aria-label={label}
        className="erp-state-meanings"
        size="small"
        pagination={false}
        tableLayout="fixed"
        scroll={compact ? undefined : { x: hasPaths ? 560 : 520 }}
        rowKey="key"
        columns={columns}
        dataSource={states}
        onRow={({ key }) => ({
          ...(onSelect && recordRowAction(() => onSelect(key), { popup: false, title: '查看相关转换' })),
          'data-state-meaning': key,
          'data-selected': selectedKey === key || undefined,
        })}
      />
    </section>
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
      <ToolbarButton size="small" onClick={onClear}>{flow.transitions.length ? '恢复全部' : '清除选中'}</ToolbarButton>
    </span>
  )
}

function StateTransitionConditions({ catalog, flow, state, stateByKey, transition, onSelectTransition, compact }) {
  const [showCodes, setShowCodes] = useState(false)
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
  const stateLabel = (key) => stateByKey.get(key).label
  const action = ({ presentation }) => (
    <div className="erp-dev-flow-transition-cell">
      {presentation.actionLabel}
      {presentation.pathKinds.filter(({ label }) => !label.split('或').some((word) => presentation.actionLabel.includes(word))).map(({ key, label }) => <Tag key={key}>{label}</Tag>)}
    </div>
  )
  const condition = ({ guard, presentation }) => (
    <div className="erp-dev-flow-transition-cell">
      <span>{guard}</span>
      {presentation.condition ? <Text type="secondary">{presentation.condition}</Text> : null}
    </div>
  )
  const permission = (permissions) => (
    <div className="erp-dev-flow-transition-cell">
      {roleNames.length ? <strong>{roleNames.join('、')}</strong> : null}
      {permissions.map((key) => <span key={key}>{PermissionLabel[key]}<span hidden={!showCodes}> <code>{key}</code></span></span>)}
      {permissions.length ? null : <span>按领域规则办理</span>}
    </div>
  )
  const columns = compact ? [
    {
      title: '动作与去向',
      key: 'path',
      width: '37%',
      render: (_, row) => (
        <div className="erp-dev-flow-transition-cell">
          {action(row)}
          <Text type="secondary">{stateLabel(row.from)} <span className="erp-state-destination"><ArrowRightOutlined aria-hidden /> {stateLabel(row.to)}</span></Text>
        </div>
      ),
    },
    {
      title: '前置条件与办理权限',
      key: 'guard',
      render: (_, row) => (
        <div className="erp-dev-flow-transition-cell">
          {condition(row)}
          {permission(row.permission)}
        </div>
      ),
    },
  ] : [
    { title: '起始状态', dataIndex: 'from', width: '12%', render: stateLabel },
    { title: '动作', key: 'action', width: '16%', render: (_, row) => action(row) },
    { title: '目标状态', dataIndex: 'to', width: '12%', render: stateLabel },
    { title: '前置条件', key: 'condition', render: (_, row) => condition(row) },
    { title: '办理权限', dataIndex: 'permission', width: showCodes ? '24%' : '18%', render: permission },
  ]
  return (
    <WorkbenchSection
      flat
      title={`精确转换条件 · ${rows.length} 条`}
      tools={rows.some((row) => row.permission.length) ? (
        <Checkbox checked={showCodes} onChange={(event) => setShowCodes(event.target.checked)}>显示权限码</Checkbox>
      ) : null}
      headingLevel={3}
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
        scroll={compact ? undefined : { x: 530 }}
        locale={{ emptyText: '当前状态没有登记的转换' }}
        onRow={(row) => ({
          ...recordRowAction(() => onSelectTransition(row.key), { popup: false, title: '查看转换条件' }),
          'data-transition-key': row.key,
          'data-path-group': row.presentation.groupKey,
          'data-exceptional': row.presentation.isExceptional,
          'data-selected-related': Boolean(state || transition),
        })}
      />
    </WorkbenchSection>
  )
}

const stateWidthKey = 'plush_dev_state_rules'
const stateVisibilityKey = `${stateWidthKey}:visibility`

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
  onOpenNode,
  relatedApprovals = [],
  initialGraphViewport,
  graphViewportRef,
  ruleTools,
  ruleAction,
  onSelectRuleAction,
}) {
  const tableId = useId()
  const toggleRef = useRef(null)
  const [wide, setWide] = useState(true)
  const [tableOnly, setTableOnly] = useState(false)
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(stateVisibilityKey) !== 'closed'
    } catch {
      return true
    }
  })
  const tableVisible = wide ? open : tableOnly
  const toggleTable = () => {
    // 窄栏只切换当前读法，不覆盖桌面的收放偏好。
    if (!wide) {
      setTableOnly(!tableOnly)
      return
    }
    setOpen(!open)
    try {
      window.localStorage.setItem(stateVisibilityKey, open ? 'closed' : 'open')
    } catch {
      // 禁用本地存储时仍可在当前页收放。
    }
  }
  const canSplit = flow && !flow.lifecycleRules.length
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
    ...related.chains.map((item) => ({ key: item.key, label: `${item.chainLabel} / ${item.nodeLabel}`, chain: item.chainKey, node: item.nodeKey })),
  ]
  const selection = state?.label || (flow && transition && getDevFlowStateTransitionPresentation(flow, transition).actionLabel)
  const showRelated = Boolean(flow && relatedItems.length && onOpenView)
  const actions = (relatedApprovals.length || showRelated || canSplit) ? (
    <>
      {relatedApprovals.length ? (
        <Dropdown
          menu={{
            items: relatedApprovals.map(({ key, label }) => ({ key, label })),
            onClick: ({ key }) => onOpenView('processes', { process: key }, { returnFocusLabel: '关联审批' }),
          }}
          trigger={['click']}
        >
          <ToolbarButton aria-label="关联审批">关联审批 · {relatedApprovals.length}</ToolbarButton>
        </Dropdown>
      ) : null}
      {showRelated && (
        <Dropdown
          menu={{
            items: relatedItems.map(({ key, label }) => ({ key, label })),
            onClick: ({ key }) => {
              const item = relatedItems.find((item) => item.key === key)
              if (item.chain) return onOpenNode(item.chain, item.node)
              onOpenView(item.view, item.patch, { returnFocusLabel: '关联查看' })
            },
          }}
          trigger={['click', 'hover']}
        >
          <ToolbarButton>关联查看<DownOutlined aria-hidden /></ToolbarButton>
        </Dropdown>
      )}
      {canSplit && (
        <ToolbarButton
          ref={toggleRef}
          icon={<LayoutOutlined aria-hidden />}
          aria-controls={tableId}
          aria-expanded={wide ? open : undefined}
          onClick={toggleTable}
        >
          {wide ? (open ? '收起表格' : '展开表格') : (tableOnly ? '查看图形' : '查看表格')}
        </ToolbarButton>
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
          tableId={tableId}
          tableVisible={tableVisible}
          wide={wide}
          onCapacityChange={setWide}
          toggleRef={toggleRef}
          catalog={catalog}
          flow={flow}
          state={state}
          transition={transition}
          onSelectState={(key) => {
            if (wide) setOpen(true)
            onSelectState(key)
          }}
          onSelectTransition={(key) => {
            if (wide) setOpen(true)
            onSelectTransition(key)
          }}
          recordRelationship={recordRelationship}
          initialGraphViewport={initialGraphViewport}
          graphViewportRef={graphViewportRef}
          ruleAction={ruleAction}
          onSelectRuleAction={onSelectRuleAction}
        />
      ) : (
        <WorkbenchSurface>
          <Empty description="请选择状态对象" />
        </WorkbenchSurface>
      )}
    </div>
  )
}

function StateRuleDetail({
  tableId,
  tableVisible,
  wide,
  onCapacityChange,
  toggleRef,
  catalog,
  flow,
  state,
  transition,
  onSelectState,
  onSelectTransition,
  recordRelationship,
  initialGraphViewport,
  graphViewportRef,
  ruleAction,
  onSelectRuleAction,
}) {
  const layout = useRef(null)
  useLayoutEffect(() => {
    if (layout.current?.querySelector(':scope > [hidden]')?.contains(document.activeElement)) {
      toggleRef.current?.focus({ preventScroll: true })
    }
  }, [wide, tableVisible, toggleRef])
  const stateByKey = useMemo(
    () => new Map(flow.states.map((item) => [item.key, item])),
    [flow]
  )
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
  const focus = (state || transition) ? (
    <StateFocus flow={flow} state={state} transition={transition} stateByKey={stateByKey} onClear={clear} />
  ) : null

  const hasActions = flow.actionRules.some((rule) => !state || rule.states.includes(state.key))
  const tabs = [
    ...(hasTransitions ? [{ value: 'conditions', label: '转换条件' }] : []),
    { value: 'states', label: '状态对照' },
    ...(hasActions ? [{ value: 'actions', label: '办理规则' }] : []),
  ]
  const [tab, setTab] = useState(ruleAction != null ? 'actions' : tabs[0].value)
  const current = tabs.some((item) => item.value === tab) ? tab : tabs[0].value
  const id = useId()
  const reader = useRef(null)
  // 五列条件表比状态对照需要更宽的列。跨过阅读边界才重排，拖动时不逐像素重建表格。
  const [size, setSize] = useState('wide')
  const compact = size === 'narrow'
  useLayoutEffect(() => {
    if (!reader.current) return undefined
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect
      if (width > 0) setSize(width < 560 ? 'narrow' : width < 760 ? 'medium' : 'wide')
    })
    observer.observe(reader.current)
    return () => observer.disconnect()
  }, [])
  const definitions = (
    <>
      {flow.dimensions.length > 0 ? (
        <section aria-label="关联状态与结果">
          {flow.dimensions.map((dimension) => <StateMeanings key={dimension.key} definition={dimension} dimension compact={compact} />)}
        </section>
      ) : null}
      <StateMeanings definition={flow} compact={compact} selectedKey={state?.key} onSelect={flow.lifecycleRules.length ? undefined : selectState} />
    </>
  )
  // 启停规则内部已有按对象切换的关系图，保留其独立阅读顺序。
  if (flow.lifecycleRules.length) {
    return (
      <WorkbenchSection className="erp-dev-flow-state-rule" aria-label={flow.label}>
        <MasterLifecycleRules flow={flow} selectedKey={ruleAction} onSelect={onSelectRuleAction} />
        {definitions}
      </WorkbenchSection>
    )
  }
  const drawing = (
    <BusinessFlowDiagram
      notation={recordRelationship ? 'lineage' : 'state'}
      relationships
      detailed={detailed}
      title={graphTitle}
      flow={recordRelationship || graph}
      label={`${flow.label}${graphTitle}`}
      selectedKey={state?.key ?? null}
      onSelect={(key) => {
        setTab('states')
        selectState(key)
      }}
      selectedEdgeKey={transition?.key}
      onSelectEdge={hasTransitions ? (key) => {
        setTab('conditions')
        selectTransition(key)
      } : undefined}
      directionBreakpoint={hasTransitions ? 560 : undefined}
      preserveReadingZoom
      initialReadingViewport={initialGraphViewport}
      readingViewportRef={graphViewportRef}
      connectionScope={hasTransitions && !recordRelationship ? flow.key : undefined}
      legend={legend}
    />
  )
  const panels = {
    conditions: hasTransitions && (
      <StateTransitionConditions
        catalog={catalog}
        flow={flow}
        state={state}
        stateByKey={stateByKey}
        transition={transition}
        onSelectTransition={selectTransition}
        compact={size !== 'wide'}
      />
    ),
    states: definitions,
    actions: <FlowActionRules flow={flow} stateKey={state?.key || ''} selectedKey={ruleAction} onSelect={onSelectRuleAction} />,
  }
  const options = tabs.map((item) => ({ ...item, tabId: `${id}-tab-${item.value}`, panelId: `${id}-${item.value}` }))
  const reference = (
    <div className="erp-dev-rule-layout" ref={reader}>
      {options.length > 1 && (
        <SlidingTabList boxed aria-label="状态规则明细" options={options} value={current} onChange={setTab} />
      )}
      {focus}
      {options.map(({ value, tabId, panelId }) => (
        <div
          key={value}
          id={panelId}
          hidden={value !== current}
          className="erp-state-reading-panel"
          role={options.length > 1 ? 'tabpanel' : undefined}
          aria-labelledby={options.length > 1 ? tabId : undefined}
        >
          {panels[value]}
        </div>
      ))}
    </div>
  )
  return (
    <WorkbenchSection className="erp-dev-flow-state-rule" aria-label={flow.label}>
      <SplitLayout
        ref={layout}
        className="erp-state-split"
        resizable
        resizeRight
        active={wide && tableVisible}
        onCapacityChange={onCapacityChange}
        label="调整表格宽度"
        controls={tableId}
        storageKey={stateWidthKey}
        initialRatio={0.35}
        min={344}
        minOther={400}
      >
        <section aria-label="图形" hidden={!wide && tableVisible}>{drawing}</section>
        <section id={tableId} aria-label="表格" hidden={!tableVisible}>{reference}</section>
      </SplitLayout>
    </WorkbenchSection>
  )
}

export { StateRulesView }
