import React from 'react'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { describeDevBusinessChainResponsibility } from '../../config/devBusinessChainProjection.mjs'
import { buildActionRelationGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'

import './businessRelations.css'

export default function BusinessActionRelations({
  actions,
  selectedKey,
  onSelect,
  allowClear = false,
  showGraph = true,
  listedRoles,
  readingViewportRef,
  initialReadingViewport,
}) {
  if (!actions.length) {
    return (
      <Empty description="当前范围没有匹配的关联动作" detail="移除筛选条件可恢复查看。" />
    )
  }
  const action = allowClear && selectedKey === '' && actions.length > 1
    ? null
    : actions.find((item) => item.key === selectedKey) || actions[0]
  const selector = actions.length > 1 && (
    <FixedFilterPicker
      label="关联动作"
      emptyLabel={allowClear ? '选择关联动作' : undefined}
      value={action?.key}
      options={actions.map((item) => ({ value: item.key, label: item.label }))}
      onChange={(key) => onSelect(key || undefined)}
    />
  )
  if (!action) return selector
  const responsibility = describeDevBusinessChainResponsibility({
    mode: action.responsibilityMode,
    ownerPoolKeys: action.roleKeys,
  })
  const stateLabel = (flow, key) =>
    flow.states.find((state) => state.key === key)?.label || key
  const conditions = [
    ...new Set(
      [
        action.condition,
        ...action.transitions.map(({ transition }) => transition.guard),
      ].filter(Boolean)
    ),
  ]
  return (
    <WorkbenchSection
      flat
      className="erp-dev-action-relations"
      aria-label="动作关联"
      data-relation-action={action.key}
      title={actions.length === 1 ? action.label : undefined}
      headingLevel={4}
    >
      {selector && <WorkbenchToolbar>{selector}</WorkbenchToolbar>}
      {showGraph && <BusinessFlowDiagram
        notation="lineage"
        key={action.key}
        relationships
        flow={buildActionRelationGraph(action)}
        readingViewportRef={readingViewportRef}
        initialReadingViewport={initialReadingViewport}
        label={`${action.label}动作上下游关系图`}
      />}
      <WorkbenchFacts
        layout="rows"
        items={[
          ...(responsibility === listedRoles ? [] : [{ label: '责任', value: responsibility }]),
          ...(action.transitions.length
            ? [
                {
                  label: '状态变化',
                  value: action.transitions
                    .map(
                      ({ flow, transition }) =>
                        `${flow.label}：${stateLabel(flow, transition.from)} → ${stateLabel(flow, transition.to)}`
                    )
                    .join('；'),
                },
              ]
            : []),
          {
            label: '关联权限',
            value:
              action.permissionKeys
                .map((key) => PermissionLabel[key] || key)
                .join('、') || '系统处理，沿用来源动作校验',
          },
        ]}
      />
      {conditions.length ? (
        <div className="erp-dev-action-relations__conditions">
          <span>办理条件</span>
          <ul>
            {conditions.map((condition) => (
              <li key={condition}>{condition}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </WorkbenchSection>
  )
}
