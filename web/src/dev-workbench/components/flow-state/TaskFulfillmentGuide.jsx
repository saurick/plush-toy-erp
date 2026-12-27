import React from 'react'
import { Button } from 'antd'
import { useLocation, useOutletContext, useSearchParams } from 'react-router-dom'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker'
import { DEV_FLOW_FINANCE_RELATIONS_TAB, DEV_FLOW_STATE_QUERY_KEYS as queryKeys, readDevFlowRelationFilters, patchDevFlowRelationFilters } from '../../pages/devFlowStateQuery.mjs'
import { FLOW_READING_CONTEXT_KEYS } from '../../pages/devFlowViewContext.mjs'
import { buildFulfillmentRelations, relationMatches, relationFiltersActive } from '../../config/devFulfillmentRelations.mjs'
import { BusinessChainRoleFilter } from './BusinessRelationFilters.jsx'
import { WorkbenchGroups, WorkbenchSection } from '../WorkbenchPattern.jsx'
import BusinessActionRelations from './BusinessActionRelations.jsx'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import {
  fulfillmentStepMatchesRole,
  fulfillmentTaskLinks,
  normalizeFulfillmentRole,
} from '../../../erp/utils/workflowFulfillment.mjs'
import {
  getFulfillmentStageCopy,
  selectFulfillmentException,
} from '../../config/devFulfillmentPresentation.mjs'
import FulfillmentSubflow from './FulfillmentSubflow.jsx'
import FulfillmentChainCanvas from './FulfillmentChainCanvas.jsx'
import FulfillmentExceptionDetails from './FulfillmentExceptionDetails.jsx'
import FinanceRelationshipsView from './FinanceRelationshipsView.jsx'
import './taskFulfillmentGuide.css'
import { productCapabilitiesForChain } from '../../config/devProductCoreRelations.mjs'

const exceptionKeys = [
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
const structureTabs = [
  { value: 'main', label: '订单全流程' },
  { value: 'exceptions', label: '异常处理' },
  { value: DEV_FLOW_FINANCE_RELATIONS_TAB, label: '财务关联概览' },
]
const exceptionOptions = catalog.exception_guides.map(({ key, label }) => ({ value: key, label }))

export default function TaskFulfillmentGuide({
  viewTools,
  businessCatalog,
  steps = catalog.fulfillment_flow,
  scoped = false,
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const modelTopic = useOutletContext()?.modelTopic
  const separateControls = !scoped || Boolean(modelTopic)
  const role = normalizeFulfillmentRole(searchParams.get(queryKeys.role))
  const filters = readDevFlowRelationFilters(searchParams)
  const filtered = relationFiltersActive(filters)
  const relations = React.useMemo(() => buildFulfillmentRelations(businessCatalog), [businessCatalog])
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
  const exceptionTypeRef = React.useRef(null)
  const view = scoped ? 'main' : searchParams.get(queryKeys.roleTab) || 'main'
  const showMain = view === 'main'
  const showFinance = view === DEV_FLOW_FINANCE_RELATIONS_TAB
  const guideKey = searchParams.get(queryKeys.exception)
  const selection = guideKey
    ? selectFulfillmentException({
        guideKey,
        planKey: searchParams.get(queryKeys.exceptionDecision),
        originStage: searchParams.get(queryKeys.exceptionOrigin),
        stepKey: searchParams.get(queryKeys.exceptionStep),
      })
    : null
  const current =
    steps.find(
      (step) => step.stage === searchParams.get(queryKeys.roleStage)
    ) ||
    (scoped
      ? steps.find((step) => fulfillmentStepMatchesRole(step, role)) || steps[0]
      : null)
  const printing = React.useContext(FlowDiagramPrintContext)
  const docked = showMain && !scoped && !printing
  const currentLabel = current
    ? `${(scoped ? steps : catalog.fulfillment_flow).findIndex((step) => step.stage === current.stage) + 1} · ${getFulfillmentStageCopy(current).label}`
    : null
  const canReturn = Boolean(selection && current)
  const relatedChainKey = selection?.guide ? selection.guide.business_chain : current?.business_chain
  const relatedChain = businessCatalog.businessChains.find((chain) => chain.key === relatedChainKey)
  const detailStep = selection
    ? steps.find((step) => step.stage === selection.origin?.stage) ||
      selection.origin
    : current
  const showDetail = Boolean(selection || (showMain && current))

  React.useLayoutEffect(() => {
    const body = detailRef.current?.closest('.app-panel-body')
    if (body) body.scrollTop = 0
  }, [current?.stage, guideKey])

  const filterActions = relations.filter((item) => steps.some((step) => step.stage === item.stage.stage)).flatMap((item) => item.actions)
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
      { state: location.state }
    )
  }
  const selectStage = (stage) =>
    update((next) => {
      detailKeys.forEach((key) => next.delete(key))
      next.set(queryKeys.roleStage, stage)
      if (!scoped) next.delete(queryKeys.roleTab)
      if (scoped && !steps.some((step) => step.stage === stage)) {
        next.set(queryKeys.chain, 'all')
        next.delete(queryKeys.node)
      }
    }, true)
  const openException = (guide, origin = null) =>
    update((next) => {
      exceptionKeys.forEach((key) => next.delete(key))
      // 查看位置与异常的业务来源分开保存，独立异常也能回到原环节。
      if (origin || current) {
        if (origin && origin !== current?.stage) {
          next.delete(queryKeys.roleSubstep)
        }
        next.set(queryKeys.roleStage, origin || current.stage)
      }
      next.set(queryKeys.exception, guide.key)
      if (guide.entry_stages.includes(origin)) {
        next.set(queryKeys.exceptionOrigin, origin)
      }
    }, true)
  const setView = (value) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      FLOW_READING_CONTEXT_KEYS.forEach((key) => next.delete(key))
      if (value !== 'main') next.set(queryKeys.roleTab, value)
      return next
    }, { state: { ...location.state, flowReturnFrames: [], flowRestoreFrame: null } })
  const closeDetail = (returnToStage = false) => {
    update((next) => {
      (returnToStage ? exceptionKeys : detailKeys).forEach((key) =>
        next.delete(key)
      )
      if (returnToStage) next.delete(queryKeys.roleTab)
    })
    if (returnToStage) return
    requestAnimationFrame(() => {
      if (openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true })
      else exceptionTypeRef.current?.focus({ preventScroll: true })
    })
  }
  const controls = (
    <WorkbenchGroups className="erp-dev-fulfillment-guide__heading">
      {!printing && modelTopic}
      {scoped ? (
        <h2>办理环节</h2>
      ) : (
        <SlidingTabList
          boxed
          aria-label="流程视图"
          value={view}
          options={structureTabs}
          onChange={setView}
        />
      )}
      {showMain ? (
        <BusinessChainRoleFilter
          catalog={businessCatalog}
          actions={filterActions}
          filters={filters}
          onChange={(patch) => setSearchParams((previous) => patchDevFlowRelationFilters(previous, patch), { state: location.state })}
        />
      ) : view === 'exceptions' ? (
        <FixedFilterPicker
          triggerRef={exceptionTypeRef}
          className="erp-dev-fulfillment-guide__exception-select"
          label="异常类型"
          emptyLabel="未指定类型"
          value={selection?.guide?.key}
          options={exceptionOptions}
          onChange={(key) => key ? openException(catalog.exception_guides.find((guide) => guide.key === key)) : closeDetail()}
        />
      ) : null}
      {viewTools}
    </WorkbenchGroups>
  )
  const title = (
    <div className="erp-dev-fulfillment-guide__detail-title">
      {canReturn && !printing && (
        <ToolbarButton onClick={() => closeDetail(true)}>返回 {getFulfillmentStageCopy(current).label}</ToolbarButton>
      )}
      <h3>{selection?.invalid ? '异常链接不可用' : selection?.guide?.label || currentLabel}</h3>
    </div>
  )
  const detail = !showFinance && showDetail ? (
    <section
      className="erp-dev-fulfillment-guide__panel"
      aria-label="流程详情"
      ref={detailRef}
      id={detailID}
    >
      {!docked && title}
      {selection?.invalid ? (
        <div role="alert">
          <p>{selection.invalid}，请重新选择异常类型。</p>
          <Button onClick={() => closeDetail()}>
            清除并重新选择
          </Button>
        </div>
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
          onSelectStep={(key) =>
            update((next) => next.set(queryKeys.exceptionStep, key))
          }
        />
      ) : current ? (
        <div
          className="erp-dev-fulfillment-guide__detail-content"
          data-stage-normal={current.stage}
        >
          {current.subflow ? (
            <FulfillmentSubflow
              step={current}
              relation={relationByStage.get(current.stage)}
              filters={filters}
              role={role}
              searchParams={searchParams}
              setSearchParams={setSearchParams}
              onOpenException={(_, key) =>
                openException(
                  catalog.exception_guides.find(
                    (guide) => guide.key === key
                  ),
                  current.stage
                )
              }
            />
          ) : (
            <>
              <p>{current.result}</p>
              {relationByStage.has(current.stage) ? <BusinessActionRelations
                actions={relationByStage.get(current.stage).actions.filter((action) => relationMatches(action, filters))}
                selectedKey={searchParams.get(queryKeys.relationAction)}
                onSelect={(key) => update((next) => next.set(queryKeys.relationAction, key))}
              /> : null}
            </>
          )}
          <section
            className="erp-dev-reading-section erp-dev-fulfillment-guide__instructions"
            key={current.stage}
          >
            <h3>办理结果与受阻处理</h3>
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
            {current.handling ? (
              <div data-stage-handling={current.stage}>
                <p>{current.handling.issues}</p>
                <p>{current.handling.action}</p>
                <p>{current.handling.resume}</p>
                <div className="erp-dev-fulfillment-guide__links">
                  {fulfillmentTaskLinks({
                    stages: current.handling.task_stages.filter(
                      (stage) => !current.stages.includes(stage)
                    ),
                  }).map((link) => (
                    <span key={link.key}>
                      {link.pathLabel}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
      {!scoped && !selection?.invalid && relatedChain && (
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
    <WorkbenchSection className="erp-dev-fulfillment-guide" id="task-fulfillment-guide" controls={separateControls ? controls : null}>
      {!separateControls && controls}
      {showFinance ? <FinanceRelationshipsView catalog={businessCatalog} /> : showMain ? (
        <>
          <p className="erp-dev-fulfillment-guide__scope-bar" role="status">
            {printing && !scoped && <strong>订单全流程</strong>}
            {filtered
              ? `匹配 ${steps.filter((step) => matchingStages.has(step.stage)).length} / ${steps.length} 个环节 · 保留上下游位置`
              : `${steps.length} 个环节${printing ? '' : ' · 点选查看办理流程'}`}
            {!scoped && !printing && <span>环节内为关联动作数，连线表示阅读顺序和约定分支，不代表办理进度</span>}
          </p>
          {scoped ? (
            <div
              className="erp-dev-fulfillment-guide__stage-picker"
              ref={overviewRef}
            >
              {steps.map((step) => (
                <Button
                  key={step.stage}
                  aria-pressed={detailStep?.stage === step.stage}
                  data-fulfillment-stage={step.stage}
                  data-role-match={filtered ? matchingStages.has(step.stage) : undefined}
                  onClick={() => selectStage(step.stage)}
                >
                  {getFulfillmentStageCopy(step).label}
                </Button>
              ))}
            </div>
          ) : (
            <FulfillmentChainCanvas
              businessCatalog={businessCatalog}
              relationByStage={relationByStage}
              role={role}
              matchingStages={filtered ? matchingStages : null}
              selectedStage={detailStep?.stage}
              selectedGuide={selection?.guide?.key}
              detailID={detailID}
              overviewRef={overviewRef}
              onSelectStage={selectStage}
              onOpenException={openException}
            />
          )}
        </>
      ) : null}
      {docked ? (
        <AppPanel
          open={showDetail}
          title={title}
          sidePanel={{ purpose: 'fulfillment', initialRatio: 0.37 }}
          onClose={() => closeDetail()}
          destroyOnHidden
        >
          {detail}
        </AppPanel>
      ) : detail}
    </WorkbenchSection>
  )
}
