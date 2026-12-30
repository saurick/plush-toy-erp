import React from 'react'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker'
import { WorkflowTaskDiscoveryCatalog as tasks } from '@/common/consts/workflowTaskDiscovery.generated.mjs'
import { getFulfillmentStageCopy } from '../../config/devFulfillmentPresentation.mjs'

export default function FulfillmentExceptionDetails({
  selection,
  embedded = false,
  onSelectPlan,
  onSelectStep,
  onSelectOrigin,
}) {
  const { guide, plan, selected, origins, origin } = selection
  const destination = selected?.stage && tasks.fulfillment_flow.find((item) => item.stage === selected.stage)
  const titleRef = React.useRef(null)
  const focusTitle = React.useRef(false)
  React.useLayoutEffect(() => {
    if (focusTitle.current) {
      focusTitle.current = false
      titleRef.current?.focus({ preventScroll: true })
    }
  }, [plan?.key])
  const showPlan = (key) => {
    focusTitle.current = true
    onSelectPlan(key)
  }
  const selectNode = (key) => {
    if (plan) onSelectStep(key)
    else if (guide.plans.some((item) => item.key === key)) showPlan(key)
  }
  return (
    <section
      className="erp-dev-fulfillment-guide__exception"
      data-exception-guide={guide.key}
    >
      {!embedded && (
        <>
          <p>来源 · {origin ? getFulfillmentStageCopy(origin).label : guide.source}</p>
          <div className="erp-dev-fulfillment-guide__exception-toolbar">
            <h4 ref={titleRef} tabIndex={-1}>{plan?.label || '处理方案'}</h4>
            {plan && guide.plans.length > 1 ? (
              <ToolbarButton onClick={() => showPlan(null)}>查看全部方案</ToolbarButton>
            ) : null}
            {plan && origins.length > 1 ? (
              <FixedFilterPicker
                className="erp-dev-fulfillment-guide__exception-select"
                label="发生环节"
                emptyLabel="未指定环节"
                value={origin?.stage}
                onChange={onSelectOrigin}
                options={origins.map((step) => ({
                  value: step.stage,
                  label: getFulfillmentStageCopy(step).label,
                }))}
              />
            ) : null}
          </div>
        </>
      )}
      <div
        data-exception-handling={plan ? '' : undefined}
        data-exception-plan={plan?.key}
      >
        <BpmnFlow
          key={plan?.key ?? 'overview'}
          stage={guide.key}
          flow={selection.graph}
          label={`${embedded && plan ? plan.label : guide.label}流程图`}
          selectedKey={selected?.key ?? 'source'}
          onSelect={selectNode}
        />
      </div>
      {selected ? (
        <div
          className="erp-dev-fulfillment-guide__focus"
          aria-live="polite"
          data-selected-exception-node={selected.key}
        >
          <strong>{selected.label}</strong>
          <p>{selected.result || selected.condition}</p>
          {destination && (
            <section aria-label="关联环节">
              <strong>{getFulfillmentStageCopy(destination).label} · {destination.role}</strong>
              <p>{destination.result}</p>
              {destination.handling?.resume && <p>恢复条件 · {destination.handling.resume}</p>}
            </section>
          )}
        </div>
      ) : (
        <p>点选方案查看办理路径。</p>
      )}
      {plan ? (
        <section
          className="erp-dev-reading-section erp-dev-fulfillment-guide__instructions"
          key={`${guide.key}:${plan.key}`}
        >
          <h3>完成条件与撤销规则</h3>
          <p>{plan.closure}</p>
          <p>{plan.recovery}</p>
          {guide.approval ? <p>{guide.approval.withdrawal}</p> : null}
        </section>
      ) : null}
    </section>
  )
}
