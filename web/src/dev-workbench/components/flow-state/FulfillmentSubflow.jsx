import React from 'react'
import { useLocation } from 'react-router-dom'
import { ArrowRightOutlined } from '@ant-design/icons'
import { buildActionRelationGraph } from '../../config/devBusinessRuleGraphs.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import { buildFulfillmentSubflow } from '../../config/devFulfillmentSubflow.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS as queryKeys } from '../../pages/devFlowStateQuery.mjs'
import { selectFulfillmentSubstep } from '../../config/devFulfillmentPresentation.mjs'
import { relationMatches, relationFiltersActive } from '../../config/devFulfillmentRelations.mjs'
import BusinessActionRelations from './BusinessActionRelations.jsx'

// 到货点数、裁片回货点数按动作的输入输出对照，不能把并列结果串成办理顺序。
export function CountHandoffs({ actions }) {
  if (!actions.length) return <Empty description="本环节没有同时满足条件的动作" detail="移除筛选条件可恢复查看。" />
  return (
    <section className="erp-dev-fulfillment-guide__counts" aria-label="点数与交接">
      {actions.map((action) => {
        const { nodes: [input, operation, result] } = buildActionRelationGraph(action)
        return (
          <article key={action.key} data-count-handoff={action.key}>
            <strong>{operation.label}</strong>
            <div className="erp-dev-fulfillment-guide__io">
              <span><small>输入</small>{input.label}</span>
              <ArrowRightOutlined aria-hidden="true" />
              <span><small>结果</small>{result.label}</span>
            </div>
            <BusinessActionRelations actions={[action]} showGraph={false} />
          </article>
        )
      })}
    </section>
  )
}

export default function FulfillmentSubflow({
  step,
  relation,
  filters,
  role,
  searchParams,
  setSearchParams,
}) {
  const location = useLocation()
  const flow = React.useMemo(() => buildFulfillmentSubflow(step), [step])
  if (!flow) return null
  const originalSelection = selectFulfillmentSubstep(
    flow,
    searchParams.get(queryKeys.roleSubstep),
    role
  )
  const filtered = relation && relationFiltersActive(filters)
  const actions = relation?.actions.filter((action) => relationMatches(action, filters)) || []
  const matchingNodes = filtered ? new Set(actions.map((action) => action.substepKey)) : null
  const selected = filtered
    ? flow.nodes.find((node) => node.key === originalSelection.key && matchingNodes.has(node.key)) || flow.nodes.find((node) => matchingNodes.has(node.key))
    : originalSelection
  const related = actions.filter((action) => action.substepKey === selected?.key)
  const selectNode = (id) => {
    const node = flow.nodes.find((item) => item.key === id)
    if (!node) return
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.set(queryKeys.roleStage, step.stage)
        next.set(queryKeys.roleSubstep, node.key)
        next.delete(queryKeys.relationAction)
        return next
      },
      { state: location.state }
    )
  }
  return (
    <section
      className="erp-dev-fulfillment-guide__subflow"
      aria-label="当前环节的子流程"
    >
      <BpmnFlow
        stage={step.stage}
        flow={flow}
        label={`${step.label}流程图`}
        selectedKey={selected?.key}
        matchingKeys={matchingNodes}
        onSelect={selectNode}
        role={role}
      />
      <div className="erp-dev-fulfillment-guide__subflow-detail">
        {selected ? (
          <div className="erp-dev-fulfillment-guide__focus" aria-live="polite" data-selected-substep={selected.key}>
            <strong>{selected.label}{selected.role ? ` · ${selected.role}` : ''}</strong>
            <p data-substep-instruction>{selected.details[0]?.text || step.result}</p>
            {selected.details.slice(1).map((detail) => (
              <p key={detail.text}>{detail.label} · {detail.text}</p>
            ))}
          </div>
        ) : <Empty description="本环节没有同时满足条件的动作" detail="结构图保留上下游位置，移除筛选可恢复查看。" />}
        {related.length > 0 && (
          <BusinessActionRelations
            actions={related}
            showGraph={false}
            selectedKey={searchParams.get(queryKeys.relationAction)}
            onSelect={(key) => setSearchParams((previous) => {
              const next = new URLSearchParams(previous)
              next.set(queryKeys.relationAction, key)
              return next
            }, { state: location.state, preventScrollReset: true })}
          />
        )}
      </div>
    </section>
  )
}
