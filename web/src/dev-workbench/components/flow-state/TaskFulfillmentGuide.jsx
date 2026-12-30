import React from 'react'
import { Button } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ArrowRightOutlined } from '@ant-design/icons'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { handlingOptions, handlingRows } from '../../config/devFulfillmentHandling.mjs'
import FormulaRefBadge from '../FormulaRefBadge.jsx'
import { DevReadingReturn, DevReferenceLink } from '../DevReadingNavigation.jsx'
import { sceneURL } from '../../config/devModelWorkspace.mjs'
import { buildFulfillmentChain } from '../../config/devFulfillmentChain.mjs'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker'
import { DEV_FLOW_STATE_QUERY_KEYS as queryKeys, readDevFlowRelationFilters, patchDevFlowRelationFilters } from '../../pages/devFlowStateQuery.mjs'
import { buildFulfillmentRelations, relationMatches, relationFiltersActive } from '../../config/devFulfillmentRelations.mjs'
import { BusinessChainRoleFilter } from './BusinessRelationFilters.jsx'
import { WorkbenchSection } from '../WorkbenchPattern.jsx'
import { BusinessMapToolbar } from './BusinessMapViewSwitch.jsx'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import {
  fulfillmentTaskLinks,
  normalizeFulfillmentRole,
} from '../../../erp/utils/workflowFulfillment.mjs'
import {
  getFulfillmentStageCopy,
  selectFulfillmentException,
} from '../../config/devFulfillmentPresentation.mjs'
import FulfillmentSubflow, { CountHandoffs } from './FulfillmentSubflow.jsx'
import BusinessMapInspector from './BusinessMapInspector.jsx'
import { useBusinessMap } from './BusinessMapLenses.jsx'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import { businessChainCanvasTargets, businessChainActionId } from '../../config/devBusinessChainDesign.mjs'
import FulfillmentChainCanvas from './FulfillmentChainCanvas.jsx'
import FulfillmentExceptionDetails from './FulfillmentExceptionDetails.jsx'
import './taskFulfillmentGuide.css'
import { productCapabilitiesForChain } from '../../config/devProductCoreRelations.mjs'

const exceptionKeys = [
  queryKeys.handling,
  queryKeys.exception,
  queryKeys.exceptionOrigin,
  queryKeys.exceptionDecision,
  queryKeys.exceptionStep,
]
const detailKeys = [
  ...exceptionKeys,
  queryKeys.roleStage,
  queryKeys.roleSubstep,
  queryKeys.relationAction,
]
const steps = catalog.fulfillment_flow
const { phases } = buildFulfillmentChain()
const exceptionOptions = catalog.exception_guides.map(({ key, label }) => ({ value: key, label }))

function StageHandling({ step, selection, onChoose, onStep }) {
  const options = handlingOptions(step)
  const guide = selection?.guide
  const rows = handlingRows(step, guide)
  const tasks = fulfillmentTaskLinks({ stages: step.handling.task_stages.filter((stage) => !step.stages.includes(stage)) })
  return (
    <section className="erp-dev-fulfillment-guide__handling" data-stage-handling={step.stage}>
      {options.length > 1 && (
        <FilterChipGroup aria-label="异常情形" options={options} value={guide?.key || 'general'} onChange={(key) => onChoose(key)} />
      )}
      <div className="erp-dev-fulfillment-guide__paths">
        <div className="erp-dev-fulfillment-guide__path-heading">
          <span>{guide ? '处理方案' : '遇到的问题'}</span>
          <span>办理方式</span>
          <span>结果或恢复条件</span>
        </div>
        {rows.map(({ key, label, action, result }) => {
          const content = <><strong>{label}</strong><ArrowRightOutlined aria-hidden="true" /><span>{action}</span><ArrowRightOutlined aria-hidden="true" /><span>{result}</span></>
          return guide && rows.length > 1 ? (
            <button
              key={key}
              type="button"
              data-handling-plan={key}
              aria-pressed={selection.plan?.key === key}
              onClick={() => onChoose(guide.key, key)}
            >{content}
            </button>
          ) : <div key={key || label}>{content}</div>
        })}
      </div>
      {guide ? (
        <FulfillmentExceptionDetails
          key={guide.key}
          embedded
          selection={selection}
          onSelectPlan={(key) => onChoose(guide.key, key)}
          onSelectStep={onStep}
        />
      ) : (
        <div className="erp-dev-fulfillment-guide__focus">
          <strong>继续办理前</strong>
          <p>{step.handling.resume}</p>
        </div>
      )}
      <section className="erp-dev-reading-section erp-dev-fulfillment-guide__instructions">
        <h3>环节处理依据</h3>
        <p>{step.handling.issues}</p>
        <p>{step.handling.action}</p>
        {guide && <p>{step.handling.resume}</p>}
        {tasks.length > 0 && (
          <div className="erp-dev-fulfillment-guide__links">
            {tasks.map((link) => <span key={link.key}>{link.pathLabel}</span>)}
          </div>
        )}
      </section>
    </section>
  )
}

export default function TaskFulfillmentGuide({ businessCatalog }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const role = normalizeFulfillmentRole(searchParams.get(queryKeys.role))
  const filters = readDevFlowRelationFilters(searchParams)
  const filtered = relationFiltersActive(filters)
  const relations = React.useMemo(() => buildFulfillmentRelations(businessCatalog), [businessCatalog])
  const groups = React.useMemo(() => new Map(relations.map(({ stage, actions }) => [
    stage.stage, actions.flatMap((action) => {
      if (!action.step) return []
      const id = businessChainActionId(action.step.key)
      const node = modelLibrary.byId.get(id)
      return [...businessChainCanvasTargets(modelLibrary, node).map((target) => target.id), id]
    }),
  ])), [relations])
  const lenses = useBusinessMap(groups, true, { labels: new Map(steps.map((step) => [step.stage, step.label])) })
  const relationByStage = new Map(relations.map((item) => [item.stage.stage, item]))
  const detailID = React.useId()
  const overviewRef = React.useRef(null)
  const detailRef = React.useRef(null)
  const openerRef = React.useRef(null)
  const openerByEntry = React.useRef(new Map())
  React.useLayoutEffect(() => {
    const opener = openerByEntry.current.get(location.key)
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  }, [location.key])
  const guideKey = searchParams.get(queryKeys.exception)
  const handling = searchParams.get(queryKeys.handling) === '1'
  const previousHandling = React.useRef(null)
  const selection = guideKey
    ? selectFulfillmentException({
        guideKey,
        planKey: searchParams.get(queryKeys.exceptionDecision),
        originStage: searchParams.get(queryKeys.exceptionOrigin),
        stepKey: searchParams.get(queryKeys.exceptionStep),
      })
    : null
  const current = steps.find((step) => step.stage === searchParams.get(queryKeys.roleStage))
  const phase = phases.find((item) => item.entries.some(({ step }) => step === current))
  const currentLabel = current && `${String(steps.indexOf(current) + 1).padStart(2, '0')} · ${getFulfillmentStageCopy(current).label}`
  const directory = Boolean(selection && !handling)
  const relatedChainKey = selection?.guide ? selection.guide.business_chain : current?.business_chain
  const relatedChain = businessCatalog.businessChains.find((chain) => chain.key === relatedChainKey)
  const detailStep = directory ? selection.origin : current
  const showDetail = Boolean(selection || current)

  React.useLayoutEffect(() => {
    const body = detailRef.current?.closest('.app-panel-body')
    if (body) body.scrollTop = 0
  }, [current?.stage, handling, directory])

  const filterActions = React.useMemo(() => relations.flatMap((item) => item.actions), [relations])
  const matchingStages = new Set(relations.filter((item) => item.actions.some((action) => relationMatches(action, filters))).map((item) => item.stage.stage))

  const update = (change, rememberOpener = false) => {
    if (rememberOpener) {
      openerRef.current = document.activeElement?.closest('button, [role="button"]')
      const entries = openerByEntry.current
      entries.set(location.key, openerRef.current)
      if (entries.size > 32) entries.delete(entries.keys().next().value)
    }
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        change(next)
        return next
      },
      { state: location.state, preventScrollReset: true }
    )
  }
  React.useLayoutEffect(() => { previousHandling.current = null }, [current?.stage])

  const selectStage = (stage) =>
    update((next) => {
      detailKeys.forEach((key) => next.delete(key))
      next.set(queryKeys.roleStage, stage)
    }, true)
  const openHandling = (step, { key = step.handling.guides[0], plan, rememberOpener = false } = {}) => {
    const guide = catalog.exception_guides.find((item) => item.key === key)
    update((next) => {
      if (current !== step) detailKeys.forEach((item) => next.delete(item))
      exceptionKeys.forEach((item) => next.delete(item))
      next.set(queryKeys.roleStage, step.stage)
      next.set(queryKeys.handling, '1')
      if (!guide) return
      next.set(queryKeys.exception, guide.key)
      if (guide.entry_stages.includes(step.stage)) next.set(queryKeys.exceptionOrigin, step.stage)
      // 此处选择阅读样例，不能据此推断已作出处置决定。
      const example = guide.key === 'purchase_rejection' && guide.plans.find((item) => item.continuation.reentry)
      next.set(queryKeys.exceptionDecision, plan || example?.key || guide.plans[0].key)
    }, rememberOpener)
  }
  const changePanel = (value) => {
    if (value === 'process') {
      previousHandling.current = { stage: current.stage, params: searchParams }
      update((next) => exceptionKeys.forEach((item) => next.delete(item)))
    } else if (previousHandling.current?.stage === current.stage) {
      const previous = previousHandling.current.params
      update((next) => exceptionKeys.forEach((item) => {
        if (previous.has(item)) next.set(item, previous.get(item))
        else next.delete(item)
      }))
    } else openHandling(current)
  }
  const openException = (guide) =>
    update((next) => {
      exceptionKeys.forEach((key) => next.delete(key))
      // 独立业务的返回位置不代表异常来源。
      next.set(queryKeys.exception, guide.key)
    }, true)
  const closeDetail = (returnToStage = false) => {
    update((next) => {
      (returnToStage ? exceptionKeys : detailKeys).forEach((key) =>
        next.delete(key)
      )
    })
    if (returnToStage) return
    requestAnimationFrame(() => {
      if (openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true })
      else overviewRef.current?.querySelector('[data-stage-card]')?.focus({ preventScroll: true })
    })
  }
  const controls = (
    <BusinessMapToolbar
      lenses={lenses}
      surface
      tools={
        <FormulaRefBadge
          modelTopic="atlas"
          label="公式依据"
          extraTopics={['levels']}
          context={{
            chainCount: businessCatalog.businessChains.length,
            chain: relatedChain?.label || '履约全景',
            equation: '环节按履约顺序阅读，业务链按职责划分，任务办结不代表事实过账。',
          }}
        />
      }
    >
      {lenses.search}
      <BusinessChainRoleFilter
        catalog={businessCatalog}
        actions={filterActions}
        filters={filters}
        onChange={(patch) => setSearchParams((previous) => patchDevFlowRelationFilters(previous, patch), { state: location.state })}
      />
    </BusinessMapToolbar>
  )
  const selectExceptionStep = (key) => update((next) => next.set(queryKeys.exceptionStep, key))
  const title = (
    <div className="erp-dev-fulfillment-guide__detail-title">
      <h3>{selection?.invalid ? '异常链接不可用' : directory ? selection.guide.label : currentLabel}</h3>
      {current && !directory && !selection?.invalid && <span>所属阶段 · {phase.label} · 负责岗位 · {current.role}</span>}
    </div>
  )
  const detail = showDetail ? (
    <section
      className="erp-dev-fulfillment-guide__panel"
      aria-label="流程详情"
      ref={detailRef}
      id={detailID}
    >
      {directory && (
        <FixedFilterPicker
          className="erp-dev-fulfillment-guide__exception-select"
          label="异常类型"
          emptyLabel="未指定类型"
          value={selection.guide?.key}
          options={exceptionOptions}
          onChange={(key) => key ? openException(catalog.exception_guides.find((guide) => guide.key === key)) : closeDetail(Boolean(current))}
        />
      )}
      {current && !selection?.invalid && !directory && (
        <div className="erp-dev-fulfillment-guide__navigation">
          <SlidingTabList
            aria-label="履约环节详情"
            options={[{ label: current.subflow ? '办理流程' : '点数与交接', value: 'process' }, { label: '异常处理', value: 'handling' }]}
            value={handling ? 'handling' : 'process'}
            onChange={changePanel}
          />
          <DevReferenceLink
            to={sceneURL(current.business_chain)}
            fromLabel="17 环节履约总图"
            buttonType="default"
            size="small"
            aria-label="下钻 L1 所属业务链"
          >
            <span>下钻 L1<span className="erp-dev-fulfillment-guide__destination"> 所属业务链</span></span>
          </DevReferenceLink>
        </div>
      )}
      {selection?.invalid ? (
        <div role="alert">
          <p>{selection.invalid}。未登记组合不生成数据，请重新选择异常类型。</p>
          <Button onClick={() => closeDetail()}>
            清除并重新选择
          </Button>
        </div>
      ) : handling && current ? (
        <StageHandling
          step={current}
          selection={selection}
          onChoose={(key, plan) => openHandling(current, { key, plan })}
          onStep={selectExceptionStep}
        />
      ) : selection?.guide ? (
        <FulfillmentExceptionDetails
          key={selection.guide.key}
          selection={selection}
          onSelectOrigin={(stage) =>
            update((next) =>
              stage
                ? next.set(queryKeys.exceptionOrigin, stage)
                : next.delete(queryKeys.exceptionOrigin)
            )
          }
          onSelectPlan={(key) =>
            update((next) => {
              if (key) next.set(queryKeys.exceptionDecision, key)
              else next.delete(queryKeys.exceptionDecision)
              next.delete(queryKeys.exceptionStep)
            })
          }
          onSelectStep={selectExceptionStep}
        />
      ) : current ? (
        <div
          className="erp-dev-fulfillment-guide__detail-content"
          key={current.stage}
          data-stage-normal={current.stage}
        >
          <BusinessMapInspector stage={current} models={lenses.cards.get(current.stage)?.items || []} evidence={lenses.evidence} />
          {current.subflow ? (
            <FulfillmentSubflow
              step={current}
              relation={relationByStage.get(current.stage)}
              filters={filters}
              role={role}
              searchParams={searchParams}
              setSearchParams={setSearchParams}
            />
          ) : (
            <CountHandoffs actions={relationByStage.get(current.stage).actions.filter((action) => relationMatches(action, filters))} />
          )}
          <section
            className="erp-dev-reading-section erp-dev-fulfillment-guide__instructions"
          >
            <h3>办理结果与岗位交接</h3>
            <p>{current.result}</p>
            {current.handoffs?.map((text) => (
              <p key={text}>{text}</p>
            ))}
            {current.approvals?.map((approval) => (
              <p key={approval.label}>
                {approval.label}：{approval.condition} 通过：
                {approval.passed} 未通过：{approval.rejected}
              </p>
            ))}
          </section>
        </div>
      ) : null}
      {!selection?.invalid && relatedChain && (
        <section aria-label="关联业务链">
          <strong>{relatedChain.label}</strong>
          <p>{relatedChain.summary}</p>
          {!selection && productCapabilitiesForChain(relatedChain.key).length > 0 && (
            <p>关联产品能力 · {productCapabilitiesForChain(relatedChain.key).join('、')}</p>
          )}
        </section>
      )}
    </section>
  ) : null
  return (
    <WorkbenchSection flat className="erp-dev-fulfillment-guide" id="task-fulfillment-guide">
      {controls}
      <div className="erp-map-stage" data-workbench-area="content">
        <DevReadingReturn />
        {filtered && (
          <p className="erp-dev-fulfillment-guide__scope-bar" role="status">
            {`匹配 ${matchingStages.size} / ${steps.length} 个环节 · 保留上下游位置`}
            <span>连线表示阅读顺序和约定分支，每个环节均可查阅异常处理。</span>
          </p>
        )}
        <FulfillmentChainCanvas
          lenses={lenses}
          businessCatalog={businessCatalog}
          handling={handling}
          onHandling={(step) => openHandling(step, { rememberOpener: true })}
          role={role}
          matchingStages={filtered ? matchingStages : null}
          selectedStage={detailStep?.stage}
          selectedGuide={selection?.guide?.key}
          detailID={detailID}
          overviewRef={overviewRef}
          onSelectStage={selectStage}
          onOpenException={openException}
        />
      </div>
      <AppPanel
        open={showDetail}
        title={title}
        sidePanel={{ purpose: 'fulfillment', initialRatio: 0.47 }}
        onClose={() => closeDetail()}
        destroyOnHidden
      >
        {detail}
      </AppPanel>
    </WorkbenchSection>
  )
}
