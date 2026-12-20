import React from 'react'
import { Button } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppSelect from '@/common/components/select/AppSelect'
import { PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { devFlowExplorerLibraryURL } from '../../config/devRoutes.mjs'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { describeDevBusinessChainResponsibility } from '../../config/devBusinessChainProjection.mjs'
import { buildActionRelationGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'

import './businessRelations.css'

export default function BusinessActionRelations({
  actions,
  selectedKey,
  onSelect,
  onOpenRules,
}) {
  const action = actions.find((item) => item.key === selectedKey) || actions[0]
  if (!action) {
    return (
      <Empty description="当前范围没有匹配的关联动作" detail="移除筛选条件可恢复查看。" />
    )
  }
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
      {actions.length > 1 ? (
        <WorkbenchToolbar>
          <AppSelect
            aria-label="关联动作"
            label="关联动作"
            allowClear={false /* 不可清空：关系图和办理条件必须对应一个关联动作。 */}
            value={action.key}
            virtual={false}
            options={actions.map((item) => ({
            value: item.key,
            label: item.label,
          }))}
            onChange={onSelect}
          />
        </WorkbenchToolbar>
      ) : null}
      <BusinessFlowDiagram key={action.key} relationships flow={buildActionRelationGraph(action)} label={`${action.label}动作上下游关系图`} />
      <WorkbenchFacts items={[{ label: '上游输入', value: action.input }, { label: '下游结果', value: action.result }]} />
      <WorkbenchFacts
        items={[
          {
            label: '责任',
            value: describeDevBusinessChainResponsibility({
              mode: action.responsibilityMode,
              ownerPoolKeys: action.roleKeys,
            }),
          },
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
      {action.step && action.stageKey && (
        <DevReadingLink
          fromLabel="订单履约"
          to={devFlowExplorerLibraryURL({ node: `step:${action.step.key}` })}
          directoryDestination={(href) => href === devFlowExplorerLibraryURL({ node: `step:${action.step.key}` })}
        >
          查看标准节点与连线
        </DevReadingLink>
      )}
      {onOpenRules && action.machineKeys.length > 0 ? (
        <Button onClick={() => onOpenRules(action)}>查看动作规则</Button>
      ) : null}
    </WorkbenchSection>
  )
}
