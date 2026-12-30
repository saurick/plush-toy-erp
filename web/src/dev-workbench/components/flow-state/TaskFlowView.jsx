import React, { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchFacts, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { getRoleDisplayName } from '../../../erp/utils/roleKeys.mjs'
import { TASK_HANDLING_ROWS, taskHandlingActions } from '../../config/devTaskHandling.mjs'
import { materialApprovalFlow, processRoutes, taskExceptionGuide, taskFlowGroups, taskFlowLabel, taskRuleObjects } from '../../config/devTaskFlow.mjs'
import { buildFulfillmentExceptionGraph } from '../../config/devFulfillmentExceptionGraph.mjs'
import { buildFulfillmentSubflow } from '../../config/devFulfillmentSubflow.mjs'
import BusinessActionRelations from './BusinessActionRelations.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import { approvalDefinitionURL, stateRuleURL } from '../../pages/devFlowStateQuery.mjs'
import TaskSwimlanes, { BpmnFlow } from './TaskSwimlanes.jsx'
import { receiptDecisionURL } from '../../config/devModeling.mjs'
import './taskFlow.css'

const outcomes = ['两级通过', '老板退回', '财务退回']
const rolesFor = (row) => row.roleKeys.map((role) => getRoleDisplayName(role)).join('、') || '按任务分派'

function RuleLinks({ catalog, reading, selection, definition, action, children }) {
  const { stage, node } = selection
  const objects = useMemo(() => taskRuleObjects(catalog, { definition, action, stage, node }), [catalog, definition, action, stage, node])
  const capture = () => reading.capture(selection)
  return (
    <WorkbenchToolbar aria-label="关联规则">
      {definition && (
        <DevReferenceLink buttonType="default" to={approvalDefinitionURL(definition, node)} captureSourceContext={capture}>
          查看审批流程
        </DevReferenceLink>
      )}
      {objects.map((flow) => (
        <DevReferenceLink buttonType="default" key={flow.key} to={stateRuleURL(flow.key)} captureSourceContext={capture}>
          {flow.key === 'workflow.task' ? '查看协同任务状态' : `查看状态流转 · ${flow.label}`}
        </DevReferenceLink>
      ))}
      {children}
    </WorkbenchToolbar>
  )
}

function MaterialHandoff({ row, catalog, reading }) {
  const model = useMemo(() => materialApprovalFlow(catalog), [catalog])
  const [index, setIndex] = useState(reading.saved?.outcome ?? 0)
  const [selected, select] = useState(reading.saved?.node ?? row.relationRef.substepKey)
  if (!model) return <p role="status">用料审批路径不完整，请核对工程用料的送审和退回定义。</p>
  const details = TASK_HANDLING_ROWS.find((item) => item.relationRef?.substepKey === selected)
  const steps = model.nodes
  const outcome = index === 0 ? '系统按厂商生成已批准采购单。采购再核对价格与交期。'
    : '退回时填写原因。工程修订后重新送审，新一轮从老板审核开始。'
  return (
    <>
      {reading.renderControls(
        <>
          <strong>模拟路径</strong>
          <Segmented
            aria-label="模拟审批路径"
            options={outcomes}
            value={outcomes[index]}
            onChange={(next) => {
              const choice = outcomes.indexOf(next)
              setIndex(choice)
              select(choice === 1 ? 'boss_review' : choice === 2 ? 'finance_review' : row.relationRef.substepKey)
            }}
          />
        </>
      )}
      <p role="status">{steps.get('material_submit').label}后交老板。{outcome}</p>
      <TaskSwimlanes {...reading.lanes} flow={model} index={index} selected={selected} onPick={select} />
      <WorkbenchFacts
        layout="rows"
        aria-label="所选交接节点"
        items={[
          { label: '所选步骤', value: steps.get(selected).label },
          { label: '办理责任', value: details ? rolesFor(details) : selected === 'purchase' ? '系统' : getRoleDisplayName(steps.get(selected).role_keys[0]) },
          { label: '结果与交接', value: details?.handoff || (selected === 'purchase' ? '生成采购订单，收货和入库另查实际单据。' : '修订后重新送老板审核。') },
        ]}
      />
      <RuleLinks catalog={catalog} reading={reading} selection={{ stage: row.relationRef.stage, outcome: index, node: selected }} />
    </>
  )
}

function ApprovalRoute({ catalog, reference, reading }) {
  const { definition, node } = reference
  const routes = useMemo(() => processRoutes(definition), [definition])
  const saved = reading.saved?.variant === definition.key ? reading.saved : null
  const [choice, setChoice] = useState(() => {
    const restored = routes.findIndex((item) => item.steps.at(-1).key === saved?.exit)
    return restored >= 0 ? restored : routes.findIndex((item) => item.steps.includes(node))
  })
  const route = routes[choice]
  const [focus, select] = useState(() => saved ? saved.node : node.key)
  const selected = definition.nodes.find((item) => item.key === focus)
  return (
    <>
      {route ? (
        <>
          {reading.renderControls(
            <>
              <strong>登记审批路径</strong>
              <FixedFilterPicker
                label="办理分支"
                value={String(choice)}
                options={routes.map(({ label }, i) => ({ value: String(i), label }))}
                onChange={(value) => {
                  const next = Number(value)
                  setChoice(next)
                  select(routes[next].steps.includes(node) ? node.key : null)
                }}
              />
            </>
          )}
          <p role="status">模拟路径 · {route.label} · {route.steps.at(-1).label}
            {!route.steps.includes(node) && ` · 此分支不经过「${node.label}」`}
          </p>
          <TaskSwimlanes
            route={route}
            selected={selected?.key}
            onPick={select}
            viewportRef={reading.lanes.viewportRef}
            initialViewport={saved?.viewport}
          />
          {selected && <p>所选步骤 · {selected.label}</p>}
        </>
      ) : <p role="status">此事项无法单独展示路径，请查看完整审批流程。</p>}
      <RuleLinks
        catalog={catalog}
        reading={reading}
        definition={definition}
        selection={{ variant: definition.key, exit: route?.steps.at(-1).key, node: selected?.key }}
      />
    </>
  )
}

function RelatedSteps({ steps, row, initial, reading, catalog }) {
  const [stage, change] = useState(steps.find((item) => item.stage === (reading.saved?.stage ?? initial?.stageKey))?.stage || steps[0].stage)
  const step = steps.find((item) => item.stage === stage)
  const flow = useMemo(() => buildFulfillmentSubflow(step), [step])
  const [focus, select] = useState(reading.saved ? reading.saved.node : initial?.substepKey)
  const selected = flow.nodes.find((item) => item.key === (focus === undefined
    ? row.relationRefs?.find(([key]) => key === stage)?.[1] : focus))
  const selection = { stage, node: selected?.key ?? null }
  const diagram = (
    <>
      <BpmnFlow
        key={stage}
        stage={stage}
        flow={flow}
        {...reading.lanes}
        label={`${step.label}流程图`}
        selectedKey={selected?.key}
        onSelect={(key) => select(key === selected?.key ? null : key)}
      />
      <p>{flow.summary}</p>
      {selected && <WorkbenchFacts
        layout="rows"
        aria-label={selected.label}
        items={selected.details.map((item, i) => ({ key: i, label: item.label, value: item.text }))}
      />}
      <RuleLinks catalog={catalog} reading={reading} selection={selection}>
        {stage === 'incoming_quality' && (
          <DevReferenceLink to={receiptDecisionURL} buttonType="default" captureSourceContext={() => reading.capture(selection)}>
            查看入库决策规则
          </DevReferenceLink>
        )}
      </RuleLinks>
    </>
  )
  return (
    <>
      {steps.length > 1 && reading.renderControls(
        <FixedFilterPicker
          label="所属环节"
          value={stage}
          onChange={(key) => { change(key); select(undefined) }}
          options={steps.map((item) => ({ value: item.stage, label: item.label }))}
        />
      )}
      {diagram}
    </>
  )
}

function ExceptionHandoff({ reference, catalog, reading }) {
  const { guide, node, originStage, plans } = reference
  const [plan, change] = useState(reading.saved?.plan || plans[0].key)
  const [focus, select] = useState(reading.saved?.node || node)
  const flow = useMemo(() => buildFulfillmentExceptionGraph(guide, {
    planKey: plan, originStage, overview: !originStage,
  }), [guide, plan, originStage])
  const selected = flow.nodes.find((item) => item.key === focus)
  return (
    <>
      {reading.renderControls(
        <>
          <strong>{guide.label}</strong>
          <FixedFilterPicker
            label="处理方案"
            options={plans.map(({ key, label }) => ({ value: key, label }))}
            value={plan}
            onChange={(key) => { change(key); select(node) }}
          />
        </>
      )}
      <p>{guide.source}</p>
      <BpmnFlow
        key={plan}
        stage={guide.key}
        flow={flow}
        label={flow.plan.label}
        selectedKey={focus}
        onSelect={select}
        viewportRef={reading.lanes.viewportRef}
        initialViewport={plan === reading.saved?.plan ? reading.saved.viewport : undefined}
      />
      <p aria-live="polite">{selected.label} · {selected.result || selected.condition}</p>
      <RuleLinks catalog={catalog} reading={reading} selection={{ plan, node: focus }} />
    </>
  )
}

function Handoff({ row, catalog, initialAction, saved, controlsHost }) {
  const viewport = useRef(null)
  const reading = {
    saved,
    // 路径选择与图中节点共用各分支的状态，切换事项时一起卸载。
    renderControls: (controls) => controlsHost && createPortal(controls, controlsHost),
    lanes: { viewportRef: viewport, initialViewport: saved?.viewport },
    graph: { readingViewportRef: viewport, initialReadingViewport: saved?.graph },
    capture: (selection) => ({
      taskFlow: {
        key: row.key,
        ...selection,
        viewport: viewport.current?.readViewport?.(),
        graph: viewport.current?.read?.(),
      },
    }),
  }
  const [variant, choose] = useState(row.processRefs?.find(({ definition }) => definition.key === saved?.variant)?.definition.key ?? row.processRefs?.[0]?.definition.key)
  const [action, pick] = useState(saved?.action ?? initialAction)
  const steps = row.flows?.filter((item) => item.subflow) || []
  const actions = useMemo(() => taskHandlingActions(catalog, row.key), [catalog, row])
  const active = actions.find((item) => item.key === action) || actions[0]
  const exception = taskExceptionGuide(row.key)
  const ref = row.processRefs?.find(({ definition }) => definition.key === variant)
  if (row.relationRef?.stage === 'sales_order') return <MaterialHandoff row={row} catalog={catalog} reading={reading} />
  return (
    <>
      {ref && (
        <>
          {row.processRefs.length > 1 ? reading.renderControls(
            <FixedFilterPicker
              label="适用流程"
              value={variant}
              onChange={choose}
              options={row.processRefs.map(({ definition }) => ({ value: definition.key, label: definition.label }))}
            />
          ) : <strong>{ref.definition.label}</strong>}
          <ApprovalRoute catalog={catalog} key={variant} reference={ref} reading={reading} />
        </>
      )}
      {steps.length > 0 && <RelatedSteps reading={reading} catalog={catalog} steps={steps} row={row} initial={actions.find((item) => item.key === initialAction)} />}
      {actions.length > 0 && !steps.length && (
        <BusinessActionRelations {...reading.graph} actions={actions} selectedKey={action} onSelect={pick} listedRoles={rolesFor(row)} />
      )}
      {exception && <ExceptionHandoff reference={exception} catalog={catalog} reading={reading} />}
      {!ref && !exception && !actions.length && !steps.length && <p role="status">此事项没有可核对的上下游连线，仅展示登记分工和交接要求。</p>}
      <WorkbenchFacts
        layout="rows"
        items={[
          { label: '办理岗位', value: [rolesFor(row), row.roleNote].filter(Boolean).join(' · ') },
          { label: '条件与输入', value: row.input },
          { label: '结果与交接', value: row.handoff },
        ]}
      />
      {!ref && !exception && !steps.length && <RuleLinks catalog={catalog} reading={reading} selection={{ action: active?.key }} action={active} />}
    </>
  )
}

export default function TaskFlowView({ catalog, stage, action }) {
  const { state } = useLocation()
  const [controlsHost, setControlsHost] = useState(null)
  const [saved, setSaved] = useState(() => state?.flowRestoreFrame?.sourceContext?.taskFlow)
  const [key, choose] = useState(() => saved?.key || stage || TASK_HANDLING_ROWS.find((item) => item.relationRef?.substepKey === 'boss_review')?.key)
  const row = TASK_HANDLING_ROWS.find((item) => item.key === key)
  return (
    <section className="erp-task-flow" aria-label="任务流">
      <WorkbenchToolbar surface aria-label="任务流操作">
        <DefinitionSelect
          id="task-flow-step"
          label="选择办理事项"
          value={key}
          selectedLabel={row && taskFlowLabel(row)}
          groups={taskFlowGroups}
          onChange={(value) => { setSaved(null); choose(value) }}
        />
        <div ref={setControlsHost} className="erp-task-flow__options" />
      </WorkbenchToolbar>
      <WorkbenchSurface className="erp-task-handoff">
        {row ? (
          <Handoff
            key={key}
            row={row}
            saved={saved}
            catalog={catalog}
            controlsHost={controlsHost}
            initialAction={key === stage ? action : undefined}
          />
        ) : <p>请选择要核对的办理事项。</p>}
      </WorkbenchSurface>
    </section>
  )
}
