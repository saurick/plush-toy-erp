import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DownOutlined,
  ExportOutlined,
} from '@ant-design/icons'
import {
  Alert,
  Button,
  Dropdown,
  Grid,
  Space,
} from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { message } from '@/common/utils/antdApp'
import Modal from '@/common/components/modal/AppModal'
import { StateRulesView } from '../components/flow-state/StateRulesView.jsx'
import { FactsView } from '../components/flow-state/FactsView.jsx'
import { FlowDiagramPrintContext } from '../components/flow-state/FlowDiagramPrintContext.mjs'
import { RuntimeView } from '../components/flow-state/RuntimeView.jsx'
import FinanceTraceView from '../components/flow-state/FinanceTraceView.jsx'
import FinanceRulesView from '../components/flow-state/FinanceRulesView.jsx'
import {
  FINANCE_RULES,
  FINANCE_TOPIC_KEYS,
  PURCHASE_FINANCE_BALANCES,
  PURCHASE_FINANCE_CHANGES,
  PURCHASE_FINANCE_STAGES,
} from '../config/devFinanceWorkbench.mjs'
import { AppliedRuleFilters } from '../components/flow-state/BusinessRelationFilters.jsx'
import {
  BusinessChainOverviewView,
  BusinessChainView,
} from '../components/flow-state/BusinessChainViews.jsx'
import {
  Title,
  VIEW_ITEMS,
  VIEW_META,
  cleanText,
  asArray,
  CatalogState,
} from '../components/flow-state/FlowStateShared.jsx'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth'

import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { WorkbenchNotice, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { BUSINESS_ROUTE_PATHS } from '@/common/consts/businessRoutePaths.mjs'
import BusinessMapViewSwitch, { BusinessMapToolbar } from '../components/flow-state/BusinessMapViewSwitch.jsx'
import { DevReadingLink, restoreDevReadingPosition } from '../components/DevReadingNavigation.jsx'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  devERPFrontendURL,
  devFlowExplorerLibraryURL,
} from '../config/devRoutes.mjs'
import {
  FLOW_READING_CONTEXT_KEYS,
  resolveDevFlowViewContext,
  restoreDevFlowPrimaryContext,
} from './devFlowViewContext.mjs'
import { buildFulfillmentRelations, buildChainActionRelations, projectFulfillmentRelations, projectChainRelations, projectAllActionRelations, relationFiltersActive } from '../config/devFulfillmentRelations.mjs'
import { buildDevBusinessChainProjection } from '../config/devBusinessChainProjection.mjs'
import { buildDevBusinessChainCustomerReview } from '../config/devBusinessChainCustomerReview.mjs'
import { DEV_CUSTOMER_QUERY_KEY } from '../config/devCustomerScope.mjs'
import useDevCustomerScope from '../hooks/useDevCustomerScope.mjs'
import DevBusinessChainCustomerReviewPrint from './DevBusinessChainCustomerReviewPrint.jsx'
import { findDevFlowApprovalState } from './devFlowStateRulePresentation.mjs'

import {
  DEV_FLOW_STATE_DEFAULT_VIEW as DEFAULT_VIEW,
  DEV_FLOW_STATE_OVERVIEW_CHAIN_KEY as ALL_BUSINESS_CHAINS_KEY,
  DEV_FLOW_STATE_QUERY_KEYS as QUERY_KEYS,
  DEV_FLOW_STATE_SELECTION_QUERY_KEYS as SELECTION_QUERY_KEYS,
  DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS as VIEW_SELECTION_QUERY_KEYS,
  canonicalizeDevFlowStateSearchParams,
  DEV_BUSINESS_RULE_VIEWS,
  DEV_FLOW_FINANCE_RELATIONS_TAB,
  resolveDevFlowViewRoute,
  readDevFlowRelationFilters,
  patchDevFlowRelationFilters,
} from './devFlowStateQuery.mjs'
import DecisionRulesView from '../components/flow-state/DecisionRulesView.jsx'
import '../styles/dev-flow-state-observatory.css'

const CATALOG_MODULE_PATH = '../config/devFlowStateCatalog.mjs'
const CATALOG_MODULES = import.meta.glob('../config/devFlowStateCatalog.mjs')

const KNOWN_QUERY_KEYS = new Set([
  ...Object.values(QUERY_KEYS),
  DEV_CUSTOMER_QUERY_KEY,
])

const VIEW_KEYS = new Set(VIEW_ITEMS.map((item) => item.value))
// The independent workbench has no ERP login. Use the registered reading
// address across origins. Business data stays in the user's ERP session.
function ERPReadingEntry({ params }) {
  const port = import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT
  const erpURL = (path) => devERPFrontendURL(new URL(path, window.location.origin), port)
  return (
    <WorkbenchNotice
      title="请在 ERP 登录会话中查询账款"
      description={port
        ? '在已登录的 ERP 开发站打开对应视图。可查看的记录取决于当前账号权限。'
        : '请在已登录的 ERP 开发站打开本页，按当前账号权限查询。'}
      action={port ? (
        <Space wrap>
          <ToolbarButton href={erpURL(BUSINESS_ROUTE_PATHS.receivables)} target="_blank" rel="noopener noreferrer">
            打开 ERP 应收
          </ToolbarButton>
          <ToolbarButton href={erpURL(BUSINESS_ROUTE_PATHS.payables)} target="_blank" rel="noopener noreferrer">打开 ERP 应付</ToolbarButton>
          <ToolbarButton href={erpURL(`${DEV_BUSINESS_RULES_ROUTE}?${params}`)} target="_blank" rel="noopener noreferrer">在 ERP 开发站核对</ToolbarButton>
        </Space>
      ) : null}
    />
  )
}

function uniqueKeys(items, keyOf) {
  const keys = items.map(keyOf)
  return keys.length === new Set(keys).size && keys.every(Boolean)
}

function validateCatalog(moduleValue) {
  const catalog = moduleValue?.DEV_FLOW_STATE_CATALOG || moduleValue?.default
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) {
    throw new Error('状态目录模块没有导出 DEV_FLOW_STATE_CATALOG')
  }
  if (
    catalog.readOnly !== true ||
    catalog.allowsActionExecution !== false ||
    catalog.allowsGenericStatusWrite !== false
  ) {
    throw new Error('目录没有闭合只读边界')
  }

  const flows = asArray(catalog.flows)
  const processDefinitions = asArray(catalog.processDefinitions)
  const businessChains = asArray(catalog.businessChains)
  const { businessChainOverview } = catalog
  const factDefinitions = asArray(catalog.factDefinitions)
  const factDefinitionGroups = asArray(catalog.factDefinitionGroups)
  if (
    flows.length === 0 ||
    processDefinitions.length === 0 ||
    businessChains.length === 0 ||
    factDefinitions.length === 0 ||
    factDefinitionGroups.length === 0 ||
    !uniqueKeys(flows, (flow) => flow.key) ||
    !uniqueKeys(processDefinitions, (definition) => definition.key) ||
    !uniqueKeys(businessChains, (chain) => chain.key) ||
    !uniqueKeys(factDefinitions, (definition) => definition.factKey) ||
    !uniqueKeys(factDefinitionGroups, (group) => group.key)
  ) {
    throw new Error('目录为空、存在重复 key 或结构不完整')
  }
  if (
    catalog.businessChainCoverage?.complete !== true ||
    catalog.businessChainCoverage?.overviewComplete !== true ||
    catalog.factLedgerCoverage?.complete !== true ||
    catalog.factRuntimeQuery?.availability !== 'unavailable'
  ) {
    throw new Error('业务链或事实目录覆盖门禁未闭合')
  }
  if (
    businessChainOverview?.key !== ALL_BUSINESS_CHAINS_KEY ||
    businessChainOverview?.readOnly !== true ||
    businessChainOverview?.allowsActionExecution !== false ||
    businessChainOverview?.runtimeAuthority !== 'design_projection_only' ||
    !uniqueKeys(asArray(businessChainOverview.lanes), (lane) => lane.key) ||
    !uniqueKeys(
      asArray(businessChainOverview.relations),
      (relation) => relation.key
    ) ||
    asArray(businessChainOverview.lanes).some(
      (lane) => lane.readOnly !== true
    ) ||
    asArray(businessChainOverview.relations).some(
      (relation) => relation.readOnly !== true
    ) ||
    businessChains.some(
      (chain) =>
        chain.readOnly !== true ||
        chain.allowsActionExecution !== false ||
        chain.runtimeAuthority !== 'design_projection_only' ||
        asArray(chain.steps).length !== asArray(chain.edges).length ||
        asArray(chain.acceptanceScenarios).length !== 6 ||
        !asArray(chain.nodes).every((node) => node.readOnly === true) ||
        !asArray(chain.edges).every((edge) => edge.readOnly === true) ||
        !asArray(chain.steps).every(
          (step) =>
            step.readOnly === true && step.allowsActionExecution === false
        ) ||
        !asArray(chain.acceptanceScenarios).every(
          (scenario) =>
            scenario.readOnly === true &&
            scenario.allowsActionExecution === false
        )
    ) ||
    factDefinitions.some(
      (definition) =>
        definition.readOnly !== true ||
        definition.runtimeProofQuery !== 'unavailable' ||
        !factDefinitionGroups.some(
          (group) => group.key === definition.displayGroupKey
        )
    ) ||
    factDefinitionGroups.some((group) => group.navigationOnly !== true)
  ) {
    throw new Error('目录包含可执行能力或伪造的运行凭证查询')
  }
  const overviewChainKeys = asArray(businessChainOverview.lanes).flatMap(
    (lane) => asArray(lane.chainKeys)
  )
  if (
    overviewChainKeys.length !== businessChains.length ||
    new Set(overviewChainKeys).size !== businessChains.length ||
    businessChains.some((chain) => !overviewChainKeys.includes(chain.key))
  ) {
    throw new Error('业务总图没有精确覆盖全部业务链')
  }
  return catalog
}

function useFlowStateCatalog() {
  const [state, setState] = useState({
    status: 'loading',
    catalog: null,
    error: '',
  })
  const requestSequenceRef = useRef(0)

  const reload = useCallback(() => {
    const requestSequence = requestSequenceRef.current + 1
    requestSequenceRef.current = requestSequence
    const loader =
      CATALOG_MODULES[CATALOG_MODULE_PATH] || Object.values(CATALOG_MODULES)[0]
    setState({ status: 'loading', catalog: null, error: '' })
    if (typeof loader !== 'function') {
      setState({
        status: 'error',
        catalog: null,
        error: '未找到状态目录，请检查开发服务后重新读取',
      })
      return
    }
    loader()
      .then((moduleValue) => {
        if (requestSequenceRef.current !== requestSequence) return
        setState({
          status: 'ready',
          catalog: validateCatalog(moduleValue),
          error: '',
        })
      })
      .catch(() => {
        if (requestSequenceRef.current !== requestSequence) return
        setState({
          status: 'error',
          catalog: null,
          error: '状态目录读取或校验失败，请重新读取。若仍失败，请核对目录与规则定义。',
        })
      })
  }, [])

  useEffect(() => {
    reload()
    return () => {
      requestSequenceRef.current += 1
    }
  }, [reload])
  return { ...state, reload }
}

function patchParams(searchParams, patch) {
  const next = new URLSearchParams(searchParams)
  for (const [key, value] of Object.entries(patch)) {
    const normalized = cleanText(value)
    if (
      value === '' &&
      [QUERY_KEYS.flow, QUERY_KEYS.process, QUERY_KEYS.fact, QUERY_KEYS.financeRule, QUERY_KEYS.ruleAction].includes(key)
    ) {
      next.set(key, '')
    } else if (!normalized) next.delete(key)
    else next.set(key, normalized)
  }
  return next
}

function invalidQueryMessages(searchParams, catalog, defaultView = DEFAULT_VIEW) {
  const messages = []
  for (const key of new Set(searchParams.keys())) {
    if (!KNOWN_QUERY_KEYS.has(key)) messages.push(`未知 query 参数：${key}`)
    if (key !== DEV_CUSTOMER_QUERY_KEY && searchParams.getAll(key).length > 1) {
      messages.push(`query 参数重复：${key}`)
    }
  }
  const readingTab = searchParams.get(QUERY_KEYS.roleTab)
  if (readingTab && ![DEV_FLOW_FINANCE_RELATIONS_TAB, 'exceptions'].includes(readingTab)) messages.push('未登记的流程视图')
  const view = cleanText(searchParams.get(QUERY_KEYS.view))
  const chainKey = cleanText(searchParams.get(QUERY_KEYS.chain))
  const nodeKey = cleanText(searchParams.get(QUERY_KEYS.node))
  const flowKey = cleanText(searchParams.get(QUERY_KEYS.flow))
  const stateKey = cleanText(searchParams.get(QUERY_KEYS.state))
  const transitionKey = cleanText(searchParams.get(QUERY_KEYS.transition))
  const processKey = cleanText(searchParams.get(QUERY_KEYS.process))
  const processNodeKey = cleanText(searchParams.get(QUERY_KEYS.processNode))
  const factKey = cleanText(searchParams.get(QUERY_KEYS.fact))
  for (const [key, values] of [
    [QUERY_KEYS.financeRule, ['', ...FINANCE_RULES.map((item) => item.key)]],
    [QUERY_KEYS.financeTopic, FINANCE_TOPIC_KEYS],
    [QUERY_KEYS.financeStep, ['0', '1', '2', '3']],
    [QUERY_KEYS.financeStage, PURCHASE_FINANCE_STAGES.map(({ value }) => value)],
    [QUERY_KEYS.financeBalance, PURCHASE_FINANCE_BALANCES.map(({ value }) => value)],
    [QUERY_KEYS.financeChange, PURCHASE_FINANCE_CHANGES.map(({ value }) => value)],
  ]) {
    if (searchParams.has(key) && !values.includes(searchParams.get(key))) messages.push('未登记的财务阅读条件')
  }
  const financeFactID = searchParams.get(QUERY_KEYS.financeFact)
  if (financeFactID !== null && (!/^[1-9]\d*$/.test(financeFactID) || !Number.isSafeInteger(Number(financeFactID)))) messages.push('账款编号无效')
  const chain = catalog.businessChains.find((item) => item.key === chainKey)
  const overviewSelected = chainKey === catalog.businessChainOverview.key
  const chainNode =
    chain && nodeKey
      ? chain.nodes.find((item) => item.key === nodeKey) || null
      : null
  const chainProjection = chain
    ? buildDevBusinessChainProjection({
        catalog,
        chainKey: chain.key,
        nodeKey: chainNode?.key || '',
      })
    : null
  const flow = catalog.flows.find((item) => item.key === flowKey)
  const activeView = view || defaultView
  if (activeView === 'chain' && readingTab === DEV_FLOW_FINANCE_RELATIONS_TAB && chainKey && !overviewSelected) {
    messages.push('请从业务地图的订单履约打开财务关联概览')
  }

  if (view && !VIEW_KEYS.has(view)) messages.push(`未知视图：${view}`)
  if (VIEW_KEYS.has(activeView)) {
    const allowedSelectionKeys = VIEW_SELECTION_QUERY_KEYS[activeView]
    for (const key of SELECTION_QUERY_KEYS) {
      if (
        cleanText(searchParams.get(key)) &&
        !allowedSelectionKeys.includes(key)
      ) {
        messages.push(`${VIEW_META[activeView].label}视图不接受参数：${key}`)
      }
    }
  }
  if (chainKey && !chain && !overviewSelected) {
    messages.push(`未知或过期业务链：${chainKey}`)
  }
  if (nodeKey && !chainKey) messages.push('链路节点缺少所属业务链')
  if (nodeKey && overviewSelected) {
    messages.push('业务总图不接受单链节点参数')
  }
  if (nodeKey && chain && !chainNode) {
    messages.push(`业务链中不存在节点：${nodeKey}`)
  }
  if (flowKey && !flow) messages.push(`未知状态对象：${flowKey}`)
  if (
    flowKey &&
    chainProjection &&
    !chainProjection.machineKeys.includes(flowKey)
  ) {
    messages.push(`状态对象不属于所选业务链：${flowKey}`)
  }
  if (stateKey && !flowKey) messages.push('状态 key 缺少所属状态对象')
  if (stateKey && flow && !flow.states.some((item) => item.key === stateKey)) {
    messages.push(`状态对象中不存在状态：${stateKey}`)
  }
  if (transitionKey && (!flow?.transitions.some((item) => item.key === transitionKey) || stateKey)) {
    messages.push('转换动作不属于当前对象，或已同时选择状态')
  }
  const actionKey = searchParams.get(QUERY_KEYS.ruleAction)
  if (actionKey && (!flow || ![
    ...flow.actionRules.filter((rule) => !stateKey || rule.states.includes(stateKey)),
    ...flow.lifecycleRules,
  ].some((rule) => rule.key === actionKey))) {
    messages.push('办理动作不属于当前对象或选中状态')
  }
  const process = catalog.processDefinitions.find((item) => item.key === processKey)
  if (processKey && !process) {
    messages.push(`未知流程 variant：${processKey}`)
  }
  if (processNodeKey && !process?.nodes.some((item) => item.key === processNodeKey)) {
    messages.push('节点不属于当前流程定义')
  }
  if (
    processKey &&
    chainProjection &&
    !chainProjection.processDefinitionKeys.includes(processKey)
  ) {
    messages.push(`流程定义不属于所选业务链：${processKey}`)
  }
  if (
    factKey &&
    !catalog.factDefinitions.some((item) => item.factKey === factKey)
  ) {
    messages.push(`未知 Fact Key：${factKey}`)
  }
  if (
    factKey &&
    chainProjection &&
    !chainProjection.factKeys.includes(factKey)
  ) {
    messages.push(`Fact 不属于所选业务链：${factKey}`)
  }
  return [...new Set(messages)]
}

export default function DevFlowStateObservatoryPage() {
  const catalogState = useFlowStateCatalog()
  const { catalog } = catalogState
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const rulesPage = location.pathname.replace(/\/+$/, '') === DEV_BUSINESS_RULES_ROUTE
  const defaultView = rulesPage ? 'states' : DEFAULT_VIEW
  const queryCanonicalization = useMemo(
    () => canonicalizeDevFlowStateSearchParams(searchParams, { defaultView }),
    [searchParams, defaultView]
  )
  const activeSearchParams = queryCanonicalization.searchParams
  const requestedView = cleanText(activeSearchParams.get(QUERY_KEYS.view))
  const view = requestedView || defaultView
  const viewRoute = resolveDevFlowViewRoute(view)
  const compactMapTools = Grid.useBreakpoint().md === false && view === 'chain'
  const [customerExportOpen, setCustomerExportOpen] = useState(false)
  const [printingCurrent, setPrintingCurrent] = useState(false)
  const [printingCustomer, setPrintingCustomer] = useState(false)
  const printRequestRef = useRef(0)
  const customerScope = useDevCustomerScope({
    searchParams,
    setSearchParams,
    normalize: customerExportOpen,
  })
  const customerReady = customerScope.status === 'ready'
  const requestedChainKey = cleanText(activeSearchParams.get(QUERY_KEYS.chain))
  const requestedNodeKey = cleanText(activeSearchParams.get(QUERY_KEYS.node))
  const requestedFlowKey = cleanText(activeSearchParams.get(QUERY_KEYS.flow))
  const requestedStateKey = cleanText(activeSearchParams.get(QUERY_KEYS.state))
  const requestedProcessKey = cleanText(
    activeSearchParams.get(QUERY_KEYS.process)
  )
  const requestedFactKey = cleanText(activeSearchParams.get(QUERY_KEYS.fact))
  const [customerReviewPrintSnapshot, setCustomerReviewPrintSnapshot] =
    useState(null)
  const sessionTokenRef = useRef(getToken())
  const [sessionRevision, setSessionRevision] = useState(0)
  const financialRecords = view === 'finance_records'
  const needsERP = financialRecords && !getToken() &&
    Boolean(import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT || import.meta.env.PLUSH_STANDALONE_WORKBENCH)
  const readingRestoreRef = useRef(location.state?.flowRestoreFrame || null)
  const ruleGraphViewportRef = useRef(null)
  const pageRef = useRef(null)
  const chainReturnRef = useRef({
    [QUERY_KEYS.chain]: requestedChainKey || ALL_BUSINESS_CHAINS_KEY,
    [QUERY_KEYS.node]: requestedNodeKey || null,
  })

  useEffect(() => {
    const resetSession = () => {
      const token = getToken()
      if (sessionTokenRef.current === token) return
      sessionTokenRef.current = token
      readingRestoreRef.current = null
      setSessionRevision((value) => value + 1)
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete(QUERY_KEYS.financeFact)
          return next
        },
        { replace: true, state: { flowReturnFrames: [], flowRuleViews: {}, flowRestoreFrame: null } }
      )
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, resetSession)
    window.addEventListener('storage', resetSession)
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, resetSession)
      window.removeEventListener('storage', resetSession)
    }
  }, [setSearchParams])

  const updateParams = useCallback(
    (patch, options = {}) => {
      setSearchParams(patchParams(activeSearchParams, patch), {
        replace: options.replace === true,
        state: { ...location.state, ...options.state, flowRestoreFrame: null },
      })
    },
    [activeSearchParams, setSearchParams, location.state]
  )

  const invalidMessages = catalog
    ? invalidQueryMessages(activeSearchParams, catalog, defaultView)
    : []
  const valid = invalidMessages.length === 0
  useEffect(() => {
    if (!queryCanonicalization.changed || viewRoute !== location.pathname) return
    if (queryCanonicalization.libraryNode) {
      if (!catalog) return
      if (valid) {
        navigate(devFlowExplorerLibraryURL({ node: queryCanonicalization.libraryNode }), { replace: true, state: location.state })
        return
      }
    }
    navigate({ pathname: location.pathname, search: queryCanonicalization.searchParams.toString(), hash: location.hash }, {
      replace: true,
      state: location.state,
    })
  }, [queryCanonicalization, catalog, valid, navigate, location.state, location.pathname, location.hash, viewRoute])

  useEffect(() => {
    if (!VIEW_KEYS.has(view) || viewRoute === location.pathname) return
    navigate({ pathname: viewRoute, search: location.search, hash: location.hash }, { replace: true, state: location.state })
  }, [view, viewRoute, location.pathname, location.search, location.hash, location.state, navigate])

  useEffect(() => {
    if (!catalog || !valid || view !== 'chain') return
    chainReturnRef.current = {
      [QUERY_KEYS.chain]:
        requestedChainKey || catalog.businessChainOverview.key,
      [QUERY_KEYS.node]:
        requestedChainKey === catalog.businessChainOverview.key
          ? null
          : requestedNodeKey || null,
    }
  }, [catalog, requestedChainKey, requestedNodeKey, valid, view])

  const overviewSelected = catalog
    ? !requestedChainKey ||
      requestedChainKey === catalog.businessChainOverview.key
    : false
  const chain = catalog
    ? catalog.businessChains.find((item) => item.key === requestedChainKey) ||
      null
    : null
  const node = chain
    ? chain.nodes.find((item) => item.key === requestedNodeKey) ||
      (!requestedNodeKey ? chain.nodes[0] : null)
    : null
  const readingContext = useMemo(
    () =>
      catalog
        ? resolveDevFlowViewContext({
            catalog,
            searchParams: activeSearchParams,
          })
        : null,
    [catalog, activeSearchParams]
  )
  const fulfillmentRelations = useMemo(() => catalog ? buildFulfillmentRelations(catalog) : [], [catalog])
  const allRelationActions = useMemo(() => catalog ? [
    ...catalog.businessChains.flatMap((item) => buildChainActionRelations(catalog, item)),
    ...fulfillmentRelations.flatMap((item) => item.actions.filter((action) => !action.step)),
  ] : [], [catalog, fulfillmentRelations])
  const stageRelation = (!requestedChainKey || overviewSelected) && !activeSearchParams.get(QUERY_KEYS.exception) && !activeSearchParams.get(QUERY_KEYS.roleTab)
    ? fulfillmentRelations.find((item) => item.stage.stage === activeSearchParams.get(QUERY_KEYS.roleStage))
    : null
  const relationFilters = useMemo(() => readDevFlowRelationFilters(activeSearchParams), [activeSearchParams])
  const chainProjection = useMemo(
    () => stageRelation ? projectFulfillmentRelations(catalog, stageRelation, relationFilters, activeSearchParams.get(QUERY_KEYS.relationAction))
      : catalog && readingContext ? projectChainRelations(catalog, readingContext.chainKey, readingContext.nodeKey, relationFilters, activeSearchParams.get(QUERY_KEYS.relationAction))
        : catalog ? projectAllActionRelations(catalog, allRelationActions, relationFilters) : null,
    [catalog, readingContext, stageRelation, activeSearchParams, allRelationActions, relationFilters]
  )
  const keepRuleSelection = catalog && rulesPage && !activeSearchParams.get(QUERY_KEYS.relationAction) && relationFiltersActive(relationFilters)
  const ruleScope = useMemo(() => {
    if (!keepRuleSelection) return chainProjection || catalog
    if (stageRelation) return projectFulfillmentRelations(catalog, stageRelation, {}, null)
    return readingContext ? buildDevBusinessChainProjection({ catalog, ...readingContext }) : catalog
  }, [keepRuleSelection, chainProjection, catalog, stageRelation, readingContext])
  const availableFlows = chainProjection?.flows || catalog?.flows || []
  const availableProcessDefinitions =
    chainProjection?.processDefinitions || catalog?.processDefinitions || []
  const availableFactDefinitions =
    chainProjection?.factDefinitions || catalog?.factDefinitions || []
  const flow =
    activeSearchParams.get(QUERY_KEYS.flow) === ''
      ? null
      : ruleScope?.flows.find((item) => item.key === requestedFlowKey) ||
        availableFlows[0] ||
        null
  const state =
    flow && requestedStateKey
      ? flow.states.find((item) => item.key === requestedStateKey)
      : null
  const transition = flow?.transitions.find((item) => item.key === activeSearchParams.get(QUERY_KEYS.transition))
  const definition =
    activeSearchParams.get(QUERY_KEYS.process) === ''
      ? null
      : ruleScope?.processDefinitions.find(
          (item) => item.key === requestedProcessKey
        ) ||
        availableProcessDefinitions[0] ||
        null
  const fact =
    !requestedFactKey
      ? null
      : (ruleScope?.factDefinitions || availableFactDefinitions).find(
          (item) => item.factKey === requestedFactKey
        ) ||
        null
  const approvalState = view === 'processes' && definition && findDevFlowApprovalState(ruleScope.flows, definition)
  const relatedApprovals = view === 'states' && flow
    ? ruleScope.processDefinitions.filter((item) => findDevFlowApprovalState(ruleScope.flows, item)?.key === flow.key)
    : []
  const customerOverlay = useMemo(() => {
    if (!catalog || !customerReady) return null
    return (
      catalog.overlays.find(
        (overlay) => overlay.customerKey === customerScope.customerKey
      ) || null
    )
  }, [catalog, customerReady, customerScope.customerKey])
  const customerReviewReady = Boolean(customerReady && customerOverlay)
  const customerReview = useMemo(() => {
    if (view !== 'chain' || !catalog || !valid || !customerReviewReady) return null
    const chainKey =
      readingContext?.chainKey ||
      (overviewSelected ? catalog.businessChainOverview.key : chain?.key)
    if (!chainKey) return null
    return buildDevBusinessChainCustomerReview({
      catalog,
      chainKey,
      customerOverlay,
    })
  }, [
    catalog,
    chain?.key,
    customerOverlay,
    customerReviewReady,
    overviewSelected,
    readingContext,
    valid,
    view,
  ])
  const customerReviewScopeKey = customerReview
    ? [
        customerScope.customerKey,
        customerReview.releaseVersion,
        readingContext?.chainKey ||
          (overviewSelected ? catalog.businessChainOverview.key : chain?.key),
      ].join(':')
    : ''
  const customerReviewPrint =
    customerReviewPrintSnapshot?.scopeKey === customerReviewScopeKey
      ? customerReviewPrintSnapshot.review
      : null

  useEffect(() => {
    if (!catalog || !valid || queryCanonicalization.changed || viewRoute !== location.pathname) return
    const patch = {}
    if (!requestedView) patch[QUERY_KEYS.view] = defaultView
    if (view === 'chain' && !requestedChainKey) {
      patch[QUERY_KEYS.chain] = catalog.businessChainOverview.key
    }
    if (view === 'chain' && !overviewSelected && !requestedNodeKey && node) {
      patch[QUERY_KEYS.node] = node.key
    }
    if (view === 'states' && requestedFlowKey !== flow?.key && flow) {
      patch[QUERY_KEYS.flow] = flow.key
      patch[QUERY_KEYS.state] = null
      patch[QUERY_KEYS.transition] = null
      patch[QUERY_KEYS.ruleAction] = null
    }
    if (
      view === 'processes' &&
      requestedProcessKey !== definition?.key &&
      definition
    ) {
      patch[QUERY_KEYS.process] = definition.key
      patch[QUERY_KEYS.processNode] = null
    }
    if (view === 'processes' && requestedProcessKey && !definition) {
      patch[QUERY_KEYS.process] = null
      patch[QUERY_KEYS.processNode] = null
    }
    if (view === 'facts' && requestedFactKey !== fact?.factKey && fact) {
      patch[QUERY_KEYS.fact] = fact.factKey
    }
    if (Object.keys(patch).length > 0) updateParams(patch, { replace: true })
  }, [
    catalog,
    chain,
    definition,
    fact,
    flow,
    node,
    overviewSelected,
    requestedChainKey,
    requestedFactKey,
    requestedFlowKey,
    requestedNodeKey,
    requestedProcessKey,
    requestedView,
    queryCanonicalization.changed,
    updateParams,
    valid,
    view,
    defaultView,
    viewRoute,
    location.pathname,
  ])

  const returnFrames = location.state?.flowReturnFrames || []
  const restoreFrame = readingRestoreRef.current || location.state?.flowRestoreFrame
  useLayoutEffect(() => {
    const frame = readingRestoreRef.current || location.state?.flowRestoreFrame
    if (!frame || catalogState.status !== 'ready') return undefined
    readingRestoreRef.current = null
    // The fulfillment diagram is mounted in the workspace panel outside the page.
    const root = Number.isFinite(frame.drawerTop)
      ? pageRef.current.closest('.app-side-layout') || pageRef.current
      : pageRef.current
    const observer = new ResizeObserver(restore)
    const contentObserver = new MutationObserver(restore)
    const expiry = window.setTimeout(stop, 5000)
    const inputs = ['wheel', 'pointerdown', 'keydown']
    function stop() {
      observer.disconnect()
      contentObserver.disconnect()
      window.clearTimeout(expiry)
      inputs.forEach((event) => window.removeEventListener(event, stop, true))
    }
    function restore() {
      const pending = [...root.querySelectorAll('[data-mermaid-status="loading"], [data-graph-status="loading"]')]
        .some((element) => element.getClientRects().length)
      if (!pending && restoreDevReadingPosition(frame)) stop()
    }
    observer.observe(root)
    contentObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mermaid-status', 'data-graph-status'] })
    inputs.forEach((event) => window.addEventListener(event, stop, true))
    restore()
    return stop
  }, [location.key, location.state?.flowRestoreFrame, catalogState.status])
  const mapNavigationId = 'dev-fulfillment-navigation'
  const captureReadingFrame = (returnFocusLabel) => {
    const active = document.activeElement
    const drawer = active?.closest('.app-panel-body')
    const navigation = document.getElementById(mapNavigationId)
    return {
      pathname: location.pathname,
      search: activeSearchParams.toString(),
      hash: location.hash,
      label: VIEW_META[view]?.label || '上一层',
      scroll: window.scrollY,
      ...(drawer ? { drawerTop: drawer.scrollTop } : {}),
      ...(navigation ? { scrollRegion: { id: navigation.id, left: navigation.scrollLeft } } : {}),
      focus: returnFocusLabel || (active?.getAttribute('aria-label') || active?.textContent || '').trim(),
      ...(rulesPage ? {
        graphViewport: ruleGraphViewportRef.current?.read(),
      } : {}),
    }
  }
  const backToReading = () => {
    const previous = returnFrames.at(-1)
    readingRestoreRef.current = previous
    navigate({ pathname: previous.pathname, search: previous.search ? `?${previous.search}` : '', hash: previous.hash || '' }, {
      state: {
        ...location.state,
        flowReturnFrames: returnFrames.slice(0, -1),
        flowRestoreFrame: previous,
      },
    })
  }
  const openView = (nextView, patch = {}, options = {}) => {
    if (options.replaceTool && nextView === view) return
    const allowedSelectionKeys = VIEW_SELECTION_QUERY_KEYS[nextView] || []
    const nextPatch = Object.fromEntries(
      SELECTION_QUERY_KEYS.map((key) => [key, null])
    )
    nextPatch[QUERY_KEYS.view] = nextView
    if (nextView === 'chain') {
      Object.assign(nextPatch, chainReturnRef.current)
    } else if (requestedChainKey) {
      nextPatch[QUERY_KEYS.chain] = requestedChainKey
      nextPatch[QUERY_KEYS.node] = requestedNodeKey || null
    }
    for (const [key, value] of Object.entries(patch)) {
      if (
        allowedSelectionKeys.includes(key) ||
        FLOW_READING_CONTEXT_KEYS.includes(key) ||
        key === QUERY_KEYS.chain ||
        key === QUERY_KEYS.node
      ) {
        nextPatch[key] = value
      }
    }
    const frame = captureReadingFrame(options.returnFocusLabel)
    const frames = options.replaceTool ? returnFrames : [...returnFrames, frame]
    const nextState = {
      ...location.state,
      flowRuleViews: {
        ...location.state?.flowRuleViews,
        ...(DEV_BUSINESS_RULE_VIEWS.includes(view) ? { [view]: frame } : {}),
      },
      flowReturnFrames: frames,
      flowRestoreFrame: null,
    }
    const previousRule = nextState.flowRuleViews[nextView]
    if (rulesPage && options.replaceTool && previousRule) {
      const restored = restoreDevFlowPrimaryContext(previousRule.search, activeSearchParams, { independentKeys: [QUERY_KEYS.financeRule] })
      readingRestoreRef.current = restored.changed ? null : { ...previousRule, focus: options.focusLabel || VIEW_META[nextView].label }
      setSearchParams(restored.searchParams, { state: nextState })
      return
    }
    const nextPathname = resolveDevFlowViewRoute(nextView)
    if (nextPathname !== location.pathname || options.returnFocusLabel) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
        replace: true,
        state: { ...location.state, flowRestoreFrame: frame },
      })
      navigate({ pathname: nextPathname, search: `?${patchParams(activeSearchParams, nextPatch)}` }, { state: nextState, preventScrollReset: true })
    } else updateParams(nextPatch, { state: nextState })
  }
  const clearChainContext = () => {
    updateParams({
      [QUERY_KEYS.chain]: null,
      [QUERY_KEYS.node]: null,
      ...Object.fromEntries(
        [...FLOW_READING_CONTEXT_KEYS, QUERY_KEYS.role, QUERY_KEYS.relationMachine, QUERY_KEYS.relationPermission].map((key) => [key, null])
      ),
    })
  }
  useEffect(() => {
    const finishPrint = () => {
      printRequestRef.current += 1
      setCustomerReviewPrintSnapshot(null)
      setPrintingCurrent(false)
      setPrintingCustomer(false)
    }
    window.addEventListener('afterprint', finishPrint)
    return () => window.removeEventListener('afterprint', finishPrint)
  }, [])

  useEffect(() => {
    setPrintingCurrent(false)
    setPrintingCustomer(false)
    setCustomerReviewPrintSnapshot(null)
    return () => {
      printRequestRef.current += 1
    }
  }, [searchParams])

  const waitForDiagramStatus = (readStatus, request) => new Promise((resolve) => {
    const startedAt = window.performance.now()
    const check = () => {
      const status = readStatus()
      if (request !== printRequestRef.current || status !== 'pending' || window.performance.now() - startedAt >= 15_000) resolve(status)
      else window.requestAnimationFrame(check)
    }
    check()
  })

  const printCurrentView = async () => {
    const request = ++printRequestRef.current
    setCustomerReviewPrintSnapshot(null)
    setPrintingCurrent(true)
    await new Promise((resolve) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    )
    if (request !== printRequestRef.current) return
    const currentStatus = () => {
      if (document.querySelector('.erp-dev-flow-main .erp-markdown-mermaid[data-mermaid-status="error"]')) return 'error'
      return document.querySelector('.erp-dev-flow-main .erp-dev-flow-loading, .erp-dev-flow-main .erp-markdown-mermaid:not([data-mermaid-status="rendered"]), .erp-dev-flow-main [data-business-flow]:not([data-graph-status="rendered"])') ? 'pending' : 'rendered'
    }
    await waitForDiagramStatus(currentStatus, request)
    if (request !== printRequestRef.current) return
    if (currentStatus() !== 'rendered') {
      setPrintingCurrent(false)
      message.info('页面内容尚未加载完成，请稍后导出')
      return
    }
    window.print()
  }

  const printCustomerReview = async () => {
    if (!customerReviewReady || !customerReview || !customerReviewScopeKey) {
      return
    }
    const request = ++printRequestRef.current
    setPrintingCustomer(true)
    setCustomerExportOpen(false)
    setPrintingCurrent(false)
    setCustomerReviewPrintSnapshot({
      scopeKey: customerReviewScopeKey,
      review: {
        ...customerReview,
        generatedAt: new Date().toISOString(),
      },
    })
    await new Promise((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    })
    const diagramStatus = () => {
      const root = document.querySelector('[data-customer-review-print-root]')
      if (!root) return 'pending'
      const diagrams = [
        ...root.querySelectorAll(
          '[data-customer-review-diagram] .erp-markdown-mermaid'
        ),
      ]
      if (
        diagrams.some((diagram) => diagram.dataset.mermaidStatus === 'error')
      ) {
        return 'error'
      }
      return diagrams.every(
        (diagram) => diagram.dataset.mermaidStatus === 'rendered'
      )
        ? 'rendered'
        : 'pending'
    }
    await waitForDiagramStatus(diagramStatus, request)
    if (request !== printRequestRef.current) return
    if (diagramStatus() !== 'rendered') {
      setPrintingCustomer(false)
      setCustomerReviewPrintSnapshot(null)
      message.error('业务链图尚未生成，请稍后重新导出')
      return
    }
    window.print()
  }
  const ruleScopeLabel = chainProjection
    ? [chainProjection.contextLabel || chainProjection.chain?.label, chainProjection.node?.label].filter(Boolean).join(' · ')
    : ''
  const ruleRelationActions = useMemo(() => {
    if (stageRelation) return stageRelation.actions
    if (!chainProjection?.chain) return allRelationActions
    return buildChainActionRelations(catalog, chainProjection.chain).filter((action) =>
      !chainProjection.node || action.nodeKeys.includes(chainProjection.node.key)
    )
  }, [catalog, chainProjection?.chain, chainProjection?.node, stageRelation, allRelationActions])
  const ruleTools = catalog && chainProjection ? (
    <section className="erp-dev-flow-rule-tools" aria-label="当前规则范围">
      <AppliedRuleFilters
        catalog={catalog}
        actions={ruleRelationActions}
        filters={relationFilters}
        onChange={(patch) => setSearchParams((previous) => patchDevFlowRelationFilters(previous, patch), { state: location.state })}
      />
      {ruleScopeLabel ? <span data-chain-projection-context={chainProjection.chain?.key || 'all'}>{ruleScopeLabel}</span> : null}
      <ToolbarButton onClick={clearChainContext}>查看全部定义</ToolbarButton>
      {activeSearchParams.has(QUERY_KEYS.relationAction) ? <ToolbarButton onClick={() => updateParams({ [QUERY_KEYS.relationAction]: null, [QUERY_KEYS.flow]: null, [QUERY_KEYS.state]: null, [QUERY_KEYS.transition]: null })}>查看本环节全部动作</ToolbarButton> : null}
    </section>
  ) : null

  const viewTools = view === 'chain' && (
    <div className="erp-dev-flow-view-tools" role="group" aria-label="流程探索工具">
      <Dropdown
        disabled={!valid || !catalog || printingCustomer}
        menu={{
          items: [
            { key: 'current', label: '当前视图 · 打印 / 保存 PDF' },
            { key: 'customer', label: '客户校对稿…' },
          ],
          onClick: ({ key }) =>
            key === 'current'
              ? printCurrentView()
              : setCustomerExportOpen(true),
        }}
      >
        <ToolbarButton aria-label="导出" title={compactMapTools ? '导出' : undefined} icon={<ExportOutlined />} loading={printingCustomer}>
          {compactMapTools ? null : <>导出 <DownOutlined /></>}
        </ToolbarButton>
      </Dropdown>
    </div>
  )
  const renderView = () => {
    if (!catalog) {
      return null
    }
    if (needsERP) return <WorkbenchToolbar surface><ERPReadingEntry params={activeSearchParams} /></WorkbenchToolbar>
    if (view === 'chain') {
      if (overviewSelected) {
        return (
          <BusinessChainOverviewView
            viewTools={viewTools}
            catalog={catalog}
          />
        )
      }
      if (!chain || !node) return null
      return (
        <BusinessChainView
          viewTools={viewTools}
          key={chain.key}
          catalog={catalog}
          chain={chain}
          node={node}
          focusNode={Boolean(searchParams.get(QUERY_KEYS.node))}
          onSelectChain={(key) =>
            openView('chain', {
              [QUERY_KEYS.chain]: key,
              [QUERY_KEYS.node]: null,
              ...Object.fromEntries(
                FLOW_READING_CONTEXT_KEYS.map((name) => [name, null])
              ),
            })
          }
          onSelectNode={(key) => updateParams({ [QUERY_KEYS.node]: key })}
        />
      )
    }
    if (view === 'finance_records') {
      return <FinanceTraceView key={sessionRevision} factID={Number(activeSearchParams.get(QUERY_KEYS.financeFact)) || null} onSelectFact={(id) => updateParams({ [QUERY_KEYS.financeFact]: id == null ? null : String(id) })} />
    }
    if (view === 'decisions') {
      return (
        <DecisionRulesView
          catalog={catalog}
          params={activeSearchParams}
          onChange={(patch, replace = true) => updateParams(patch, { replace })}
        />
      )
    }
    if (view === 'finance_rules') {
      return (
        <FinanceRulesView
          ruleKey={activeSearchParams.get(QUERY_KEYS.financeRule)}
          onSelectRule={(key) => updateParams({ [QUERY_KEYS.financeRule]: key })}
          recordsAction={(
            <DevReadingLink to={`${DEV_BUSINESS_RULES_ROUTE}?view=finance_records`} buttonType="default" fromLabel="财务口径">
              查询财务记录
            </DevReadingLink>
          )}
        />
      )
    }
    if (view === 'processes') {
      return (
        <RuntimeView
          catalog={catalog}
          projection={chainProjection}
          definition={definition}
          onSelectDefinition={(key) =>
            updateParams({ [QUERY_KEYS.process]: key ?? '', [QUERY_KEYS.processNode]: null })
          }
          selectedNodeKey={activeSearchParams.get(QUERY_KEYS.processNode)}
          onSelectNode={(key) => updateParams({ [QUERY_KEYS.processNode]: key })}
          onOpenState={approvalState ? () => openView('states', { [QUERY_KEYS.flow]: approvalState.key }, { returnFocusLabel: '查看状态规则' }) : undefined}
          initialGraphViewport={restoreFrame?.graphViewport}
          graphViewportRef={ruleGraphViewportRef}
          ruleTools={ruleTools}
        />
      )
    }
    if (view === 'facts') {
      return (
        <FactsView
          catalog={catalog}
          projection={chainProjection}
          fact={fact}
          onSelectFact={(key) => updateParams({ [QUERY_KEYS.fact]: key ?? '' })}
          onOpenState={(key) =>
            openView('states', {
              [QUERY_KEYS.flow]: key,
              [QUERY_KEYS.state]: null,
            }, { returnFocusLabel: '查看状态规则' })
          }
          ruleTools={ruleTools}
        />
      )
    }
    return (
      <StateRulesView
        catalog={catalog}
        projection={chainProjection}
        flow={flow}
        state={state}
        transition={transition}
        onSelectFlow={(key) =>
          updateParams({
            [QUERY_KEYS.flow]: key ?? '',
            [QUERY_KEYS.state]: null,
            [QUERY_KEYS.transition]: null,
            [QUERY_KEYS.ruleAction]: null,
          })
        }
        onSelectState={(key) => updateParams({ [QUERY_KEYS.state]: key, [QUERY_KEYS.transition]: null, [QUERY_KEYS.ruleAction]: null })}
        onSelectTransition={(key) => updateParams({ [QUERY_KEYS.transition]: key, [QUERY_KEYS.state]: null, [QUERY_KEYS.ruleAction]: null })}
        ruleAction={activeSearchParams.get(QUERY_KEYS.ruleAction)}
        onSelectRuleAction={(key) => updateParams({ [QUERY_KEYS.ruleAction]: key })}
        onOpenView={openView}
        relatedApprovals={relatedApprovals}
        initialGraphViewport={restoreFrame?.graphViewport}
        graphViewportRef={ruleGraphViewportRef}
        ruleTools={ruleTools}
      />
    )
  }

  const previous = returnFrames.at(-1)
  const reference = chain ? [chain.label, requestedNodeKey && node?.label].filter(Boolean).join(' / ') : null
  return (
    <div
      ref={pageRef}
      className="erp-dev-flow-state-page erp-dev-workspace-page"
      data-dev-flow-state-observatory
      data-catalog-status={catalogState.status}
      data-flow-print-current={printingCurrent || undefined}
    >
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-flow-header"
        navigation={!printingCurrent && !rulesPage && view === 'chain' ? <BusinessMapViewSwitch id={mapNavigationId} value="fulfillment" chain={stageRelation?.stage.business_chain || chain?.key} /> : null}
        title={<Title level={1}>{rulesPage ? '规则与事实' : DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]}</Title>}
        onWorkspaceViewChange={({ search, label }, active) => {
          if (catalogState.status === 'loading') return true
          const targetView = new URLSearchParams(search).get('view') || 'states'
          if (active && !financialRecords) return true
          if (financialRecords && active && previous?.pathname === DEV_BUSINESS_RULES_ROUTE &&
              new URLSearchParams(previous.search).get(QUERY_KEYS.view) === 'finance_rules') backToReading()
          else openView(targetView, {}, { replaceTool: true, focusLabel: label })
          return true
        }}
      />

      {view === 'chain' && reference ? (
        <div className="erp-dev-flow-reading-context"><span className="erp-dev-flow-context-path">{reference}</span></div>
      ) : null}
      <Modal
        title="客户校对稿"
        open={view === 'chain' && customerExportOpen}
        onCancel={() => {
          if (!printingCustomer) setCustomerExportOpen(false)
        }}
        closable={!printingCustomer}
        keyboard={!printingCustomer}
        maskClosable={!printingCustomer}
        cancelButtonProps={{ disabled: printingCustomer }}
        onOk={printCustomerReview}
        okText="打印 / 保存 PDF"
        confirmLoading={printingCustomer}
        okButtonProps={{ disabled: !customerReviewReady || !customerReview }}
      >
        <p>
          {`导出范围：${
            customerReview?.documentTitle ||
            chainProjection?.chain?.label ||
            chain?.label ||
            catalog?.businessChainOverview.label
          }`}
        </p>
        <DevCustomerScopeSelector
          scope={customerScope}
          onChange={customerScope.selectCustomer}
          label="客户"
          note="按所选客户配置生成设计校对稿；如需导出当前页面，请选择「当前视图」。"
          invalidDescription="当前客户尚未登记校对预览，请选择已登记客户。"
        />
        {customerReady && !customerOverlay ? (
          <Alert
            type="warning"
            showIcon
            message="该客户没有业务链配置预览，暂不能导出校对稿"
          />
        ) : null}
      </Modal>
      <main
        key={`view-${sessionRevision}`}
        className="erp-dev-flow-main"
        data-flow-state-view={view}
      >
        {viewTools && (!valid || !catalog) && <BusinessMapToolbar surface tools={viewTools} />}
        <CatalogState state={catalogState} onRetry={catalogState.reload} />
        {catalogState.status === 'ready' &&
        catalog &&
        invalidMessages.length > 0 ? (
          <Alert
            showIcon
            type="warning"
            message="无效或过期深链接，已按 fail closed 停止加载"
            description={
              <Space direction="vertical">
                <ul>
                  {invalidMessages.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
                <Button
                  type="primary"
                  onClick={() => {
                    navigate({
                      pathname: DEV_STATUS_FLOWS_ROUTE,
                      search: new URLSearchParams({
                        view: 'chain',
                        chain: catalog.businessChainOverview.key,
                      }).toString(),
                    }, { replace: true })
                  }}
                >
                  恢复到业务总图
                </Button>
              </Space>
            }
          />
        ) : null}
        {catalogState.status === 'ready' && catalog && valid
          ? <FlowDiagramPrintContext.Provider value={printingCurrent}>{renderView()}</FlowDiagramPrintContext.Provider>
          : null}
      </main>
      <DevBusinessChainCustomerReviewPrint review={customerReviewPrint} />
    </div>
  )
}
