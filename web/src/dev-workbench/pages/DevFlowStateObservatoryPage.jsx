import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DownOutlined,
  ExportOutlined,
  FileSearchOutlined,
} from '@ant-design/icons'
import {
  Alert,
  Button,
  Dropdown,
  Grid,
  Space,
  Spin,
  Tag,
} from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { message } from '@/common/utils/antdApp'
import Modal from '@/common/components/modal/AppModal'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { StateRulesView } from '../components/flow-state/StateRulesView.jsx'
import { FactsView } from '../components/flow-state/FactsView.jsx'
import { FlowDiagramPrintContext } from '../components/flow-state/FlowDiagramPrintContext.mjs'
import { RuntimeView } from '../components/flow-state/RuntimeView.jsx'
import { WorkflowView } from '../components/flow-state/WorkflowView.jsx'
import BusinessChainInstanceView from '../components/flow-state/BusinessChainInstanceView.jsx'
import FinanceTraceView from '../components/flow-state/FinanceTraceView.jsx'
import FinanceRulesView from '../components/flow-state/FinanceRulesView.jsx'
import {
  FINANCE_RULES,
  FINANCE_TOPIC_KEYS,
  PURCHASE_FINANCE_CHANGES,
  PURCHASE_FINANCE_STAGES,
} from '../config/devFinanceWorkbench.mjs'
import BusinessRelationFilters from '../components/flow-state/BusinessRelationFilters.jsx'
import { TaskFinder } from '../components/flow-state/FlowTaskContext.jsx'
import {
  BusinessChainOverviewView,
  BusinessChainView,
} from '../components/flow-state/BusinessChainViews.jsx'
import {
  Text,
  Title,
  VIEW_ITEMS,
  VIEW_META,
  cleanText,
  asArray,
  CatalogState,
  MemoryStrip,
} from '../components/flow-state/FlowStateShared.jsx'
import SearchInput from '@/common/components/SearchInput'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth'
import { getWorkflowTask } from '@/common/api/workflowReadApi.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'

import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav, { useDevWorkspaceNavigation } from '../components/DevPageNav.jsx'
import { WorkbenchNotice } from '../components/WorkbenchPattern.jsx'
import { BUSINESS_ROUTE_PATHS } from '@/common/consts/businessRoutePaths.mjs'
import { workflowTaskLinkPath } from '@/common/utils/workflowTaskLinkPath.mjs'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import { DevReadingLink, restoreDevReadingPosition } from '../components/DevReadingNavigation.jsx'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  devERPFrontendURL,
} from '../config/devRoutes.mjs'
import {
  FLOW_READING_CONTEXT_KEYS,
  flowCheckReference,
  resolveDevFlowViewContext,
  restoreDevFlowPrimaryContext,
} from './devFlowViewContext.mjs'
import { buildFulfillmentRelations, buildChainActionRelations, projectFulfillmentRelations, projectChainRelations, projectAllActionRelations, relationFiltersActive } from '../config/devFulfillmentRelations.mjs'
import { buildDevBusinessChainProjection } from '../config/devBusinessChainProjection.mjs'
import { buildDevBusinessChainCustomerReview } from '../config/devBusinessChainCustomerReview.mjs'
import { DEV_CUSTOMER_QUERY_KEY } from '../config/devCustomerScope.mjs'
import useDevCustomerScope from '../hooks/useDevCustomerScope.mjs'
import DevBusinessChainCustomerReviewPrint from './DevBusinessChainCustomerReviewPrint.jsx'
import { parseDevFlowStateTaskIDReference } from './devFlowStateTaskLookup.mjs'
import {
  buildDevFlowDefinitionSearchGroups,
  normalizeDevFlowDefinitionSearchText,
} from './devFlowDefinitionSearch.mjs'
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
  DEV_FLOW_PORTS_TAB,
  resolveDevFlowViewRoute,
  readDevFlowRelationFilters,
  patchDevFlowRelationFilters,
} from './devFlowStateQuery.mjs'
import '../styles/dev-flow-state-observatory.css'

const CATALOG_MODULE_PATH = '../config/devFlowStateCatalog.mjs'
const CATALOG_MODULES = import.meta.glob('../config/devFlowStateCatalog.mjs')

const KNOWN_QUERY_KEYS = new Set([
  ...Object.values(QUERY_KEYS),
  DEV_CUSTOMER_QUERY_KEY,
])

const VIEW_KEYS = new Set(VIEW_ITEMS.map((item) => item.value))
const TRACKING_VIEWS = ['runtime', 'tracking', 'workflow'].map((value) => ({
  value,
  label: value === 'tracking' ? '关联任务' : VIEW_META[value].label,
}))

// The independent workbench has no ERP login. Use the registered reading
// address across origins. Business data stays in the user's ERP session.
function ERPReadingEntry({ finance, params }) {
  const port = import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT
  const erpURL = (path) => devERPFrontendURL(new URL(path, window.location.origin), port)
  const route = finance ? DEV_BUSINESS_RULES_ROUTE : DEV_STATUS_FLOWS_ROUTE
  const businessPage = finance ? BUSINESS_ROUTE_PATHS.receivables : BUSINESS_ROUTE_PATHS.businessDashboard
  return (
    <WorkbenchNotice
      title={finance ? '请在 ERP 登录会话中查询账款' : '请在 ERP 登录会话中按单核对'}
      description={port
        ? '在已登录的 ERP 开发站打开对应视图。可查看的记录取决于当前账号权限。'
        : '请在已登录的 ERP 开发站打开本页，按当前账号权限查询。'}
      action={port ? (
        <Space wrap>
          <Button href={erpURL(businessPage)} target="_blank" rel="noopener noreferrer">
            {finance ? '打开 ERP 应收' : '打开 ERP 进度看板'}
          </Button>
          {finance && <Button href={erpURL(BUSINESS_ROUTE_PATHS.payables)} target="_blank" rel="noopener noreferrer">打开 ERP 应付</Button>}
          <Button href={erpURL(`${route}?${params}`)} target="_blank" rel="noopener noreferrer">在 ERP 开发站核对</Button>
        </Space>
      ) : null}
    />
  )
}

const DEFINITION_SEARCH_GUIDE_GROUPS = Object.freeze([
  {
    label: '业务对象或业务链',
    examples: Object.freeze(['销售订单', '生产 入库']),
  },
  {
    label: '流程或节点',
    examples: Object.freeze(['销售 PMC', '财务放行']),
  },
  {
    label: '状态',
    examples: Object.freeze(['已提交', '阻塞']),
  },
  {
    label: '事实定义',
    examples: Object.freeze(['采购入库', '出货事实']),
  },
  {
    label: '稳定 key（排障）',
    examples: Object.freeze(['source.sales_order', 'fact.shipment']),
  },
])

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
        error: `未找到 ${CATALOG_MODULE_PATH}`,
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
      .catch((error) => {
        if (requestSequenceRef.current !== requestSequence) return
        setState({
          status: 'error',
          catalog: null,
          error: cleanText(error?.message) || '目录加载失败',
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

function DefinitionSearch({ catalog, onOpen, onOpenTaskLookup }) {
  const [searchKeyword, setSearchKeyword] = useState('')
  const [searchGuideOpen, setSearchGuideOpen] = useState(false)
  const normalized = normalizeDevFlowDefinitionSearchText(searchKeyword)
  const groups = useMemo(
    () => buildDevFlowDefinitionSearchGroups(catalog, searchKeyword).filter(({ items }) => items.length),
    [catalog, searchKeyword]
  )
  const resultCount = groups.reduce(
    (count, group) => count + group.items.length,
    0
  )
  const clearSearch = () => {
    setSearchKeyword('')
  }
  const openResult = (item) => {
    clearSearch()
    onOpen(item)
  }
  const searchExample = (keyword) => {
    setSearchKeyword(keyword)
    setSearchGuideOpen(false)
  }
  const openTaskLookup = () => {
    const keyword = searchKeyword
    clearSearch()
    setSearchGuideOpen(false)
    onOpenTaskLookup(keyword)
  }

  const searchGuide = (
    <div
      className="erp-dev-flow-search-guide"
      id="dev-flow-definition-search-guide"
      data-definition-search-guide
    >
      <p>这个框查目录定义，不查具体任务、运行实例或真实业务记录。</p>
      <ul>
        {DEFINITION_SEARCH_GUIDE_GROUPS.map((group) => (
          <li key={group.label}>
            <strong>{group.label}</strong>
            <div className="erp-dev-flow-search-guide__examples">
              {group.examples.map((example) => (
                <Button
                  key={example}
                  size="small"
                  onClick={() => searchExample(example)}
                >
                  {example}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <small>多个词用空格组合；点击示例会直接带入并搜索。</small>
    </div>
  )

  return (
    <section
      className="erp-dev-flow-global-search"
      aria-labelledby="dev-flow-global-search-title"
    >
      <div className="erp-dev-flow-section-heading">
        <div>
          <Space size={6} wrap>
            <Text strong id="dev-flow-global-search-title">
              跨视图查定义
            </Text>
          </Space>
          <Text type="secondary">
            搜索业务链、流程、状态和事实定义。查某张订单的进度，请使用“定位业务”。
          </Text>
        </div>
        <Space size={8} wrap>
          <SupplementalHelp
            label="搜索范围"
            aria-label="可以搜什么"
            placement="bottomRight"
            open={searchGuideOpen}
            title="这个框可以搜什么"
            content={searchGuide}
            onOpenChange={setSearchGuideOpen}
          >可以搜什么
          </SupplementalHelp>
          <Button onClick={openTaskLookup}>去查真实任务</Button>
        </Space>
      </div>
      <SearchInput
        allowClear
        maxLength={500}
        value={searchKeyword}
        placeholder="搜业务定义"
        searchHint="本页 5 个视图的定义总索引，不属于当前 Tab；不搜索具体任务、运行实例或真实业务记录"
        aria-autocomplete="list"
        aria-expanded={Boolean(normalized)}
        aria-controls="dev-flow-definition-search-results"
        onSearch={(value) => setSearchKeyword(value)}
      />
      {normalized ? (
        <Directory
          as="div"
          className="erp-dev-flow-search-results"
          id="dev-flow-definition-search-results"
          aria-label="定义搜索结果"
          title={<strong>定义目录</strong>}
          actions={<Tag>{resultCount} 个定义</Tag>}
        >
          {resultCount > 0 ? (
            <div className="erp-dev-flow-search-groups">
              {groups.map((group) => (
                <DirectoryGroup
                  key={group.key}
                  branchAs="ul"
                  label={<><span>{group.label}</span><span>{group.items.length}</span></>}
                >
                  {group.items.map((item) => (
                    <li key={`${item.type}:${item.key}`}>
                      <DirectoryItem className="erp-directory-item--stacked" onClick={() => openResult(item)}>
                        <strong>{item.label}</strong>
                        {item.matchContext ? <small>{item.matchContext}</small> : null}
                        <code>{item.key}</code>
                      </DirectoryItem>
                    </li>
                  ))}
                </DirectoryGroup>
              ))}
            </div>
          ) : (
            <Empty
              description="没有匹配定义；具体任务请使用“去查真实任务”"
            />
          )}
        </Directory>
      ) : null}
    </section>
  )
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
  if (readingTab && ![DEV_FLOW_FINANCE_RELATIONS_TAB, DEV_FLOW_PORTS_TAB, 'exceptions'].includes(readingTab)) messages.push('未登记的流程视图')
  const view = cleanText(searchParams.get(QUERY_KEYS.view))
  const chainKey = cleanText(searchParams.get(QUERY_KEYS.chain))
  const nodeKey = cleanText(searchParams.get(QUERY_KEYS.node))
  const flowKey = cleanText(searchParams.get(QUERY_KEYS.flow))
  const stateKey = cleanText(searchParams.get(QUERY_KEYS.state))
  const transitionKey = cleanText(searchParams.get(QUERY_KEYS.transition))
  const processKey = cleanText(searchParams.get(QUERY_KEYS.process))
  const processNodeKey = cleanText(searchParams.get(QUERY_KEYS.processNode))
  const factKey = cleanText(searchParams.get(QUERY_KEYS.fact))
  const taskId = cleanText(searchParams.get(QUERY_KEYS.taskId))
  for (const [key, values] of [
    [QUERY_KEYS.financeRule, ['', ...FINANCE_RULES.map((item) => item.key)]],
    [QUERY_KEYS.financeTopic, FINANCE_TOPIC_KEYS],
    [QUERY_KEYS.financeStep, ['0', '1', '2', '3']],
    [QUERY_KEYS.financeStage, PURCHASE_FINANCE_STAGES.map(({ value }) => value)],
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
  if (activeView === 'chain' && readingTab === DEV_FLOW_PORTS_TAB && chainKey && !overviewSelected) {
    messages.push('请从业务地图的订单履约打开输入输出端口')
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
  if (
    searchParams.get(QUERY_KEYS.taskFilter) &&
    !['all', 'pending', 'exceptions'].includes(
      searchParams.get(QUERY_KEYS.taskFilter)
    )
  ) {
    messages.push('无效的任务筛选')
  }
  if (taskId && !parseDevFlowStateTaskIDReference(taskId)) {
    messages.push('task_id 必须是大于 0 的整数')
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
  const [definitionSearchOpen, setDefinitionSearchOpen] = useState(false)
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
  const taskId = cleanText(activeSearchParams.get(QUERY_KEYS.taskId))
  const [finderRevision, setFinderRevision] = useState(0)
  const [taskDraft, setTaskDraft] = useState(location.state?.flowRestoreFrame?.draft ?? taskId)
  const [selectedTask, setSelectedTask] = useState(null)
  const [customerReviewPrintSnapshot, setCustomerReviewPrintSnapshot] =
    useState(null)
  const taskSelectionRef = useRef(taskId)
  const sessionTokenRef = useRef(getToken())
  const [sessionRevision, setSessionRevision] = useState(0)
  const workspace = useDevWorkspaceNavigation()
  const checking = TRACKING_VIEWS.some((item) => item.value === view)
  const financialRecords = view === 'finance_records'
  const needsERP = (checking || financialRecords) && !getToken() &&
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
      taskSelectionRef.current = ''
      setSelectedTask(null)
      setTaskDraft('')
      setSessionRevision((value) => value + 1)
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete(QUERY_KEYS.taskId)
          next.delete(QUERY_KEYS.financeFact)
          next.delete(QUERY_KEYS.taskFilter)
          next.delete(QUERY_KEYS.taskGroup)
          if (checking) next.set(QUERY_KEYS.view, 'tracking')
          return next
        },
        { replace: true, state: { flowReturnFrames: [], flowRuleViews: {}, flowRestoreFrame: null, flowTaskContext: false } }
      )
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, resetSession)
    window.addEventListener('storage', resetSession)
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, resetSession)
      window.removeEventListener('storage', resetSession)
    }
  }, [setSearchParams, checking])

  useEffect(() => {
    if (taskSelectionRef.current === taskId) return
    taskSelectionRef.current = taskId
    setSelectedTask(null)
    setTaskDraft(taskId)
  }, [taskId])

  useEffect(() => {
    if (
      !Number.isSafeInteger(selectedTask?.id) ||
      String(selectedTask.id) !== taskId
    ) {
      return
    }
    const selectedTaskName = cleanText(selectedTask.task_name)
    if (selectedTaskName) setTaskDraft(selectedTaskName)
  }, [selectedTask, taskId])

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
  const [taskRead, setTaskRead] = useState(null)
  const [taskReadRevision, setTaskReadRevision] = useState(0)
  const needsTaskDetail = Boolean(valid && !needsERP && taskId && !['chain', 'tracking', 'processes', 'finance_records', 'finance_rules'].includes(view) && String(selectedTask?.id || '') !== taskId)

  useEffect(() => {
    if (!needsTaskDetail) return undefined
    const controller = new AbortController()
    setTaskRead({ taskId, status: 'loading' })
    getWorkflowTask(Number(taskId), { signal: controller.signal })
      .then((task) => {
        if (!controller.signal.aborted) setSelectedTask(task)
      })
      .catch((error) => {
        if (controller.signal.aborted || isRpcAbortError(error)) return
        setTaskRead({ taskId, status: 'error', error: getActionErrorMessage(error, '读取当前任务', { fallback: '读取失败，请确认当前任务仍可查看后重试' }) })
      })
    return () => controller.abort()
  }, [needsTaskDetail, taskId, taskReadRevision, sessionRevision])

  useEffect(() => {
    if (!queryCanonicalization.changed || viewRoute !== location.pathname) return
    navigate({ pathname: location.pathname, search: queryCanonicalization.searchParams.toString(), hash: location.hash }, {
      replace: true,
      state: location.state,
    })
  }, [queryCanonicalization, navigate, location.state, location.pathname, location.hash, viewRoute])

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
  const taskScoped = checking || (!['processes', 'chain', 'finance_rules', 'finance_records'].includes(view) &&
    (location.state?.flowTaskContext ?? Boolean(taskId)))
  const readingContext = useMemo(
    () =>
      catalog
        ? resolveDevFlowViewContext({
            catalog,
            searchParams: activeSearchParams,
            task: selectedTask,
            taskScoped,
          })
        : null,
    [catalog, activeSearchParams, selectedTask, taskScoped]
  )
  const fulfillmentRelations = useMemo(() => catalog ? buildFulfillmentRelations(catalog) : [], [catalog])
  const allRelationActions = useMemo(() => catalog ? [
    ...catalog.businessChains.flatMap((item) => buildChainActionRelations(catalog, item)),
    ...fulfillmentRelations.flatMap((item) => item.actions.filter((action) => !action.step)),
  ] : [], [catalog, fulfillmentRelations])
  const stageRelation = !taskScoped && (!requestedChainKey || overviewSelected) && !activeSearchParams.get(QUERY_KEYS.exception) && !activeSearchParams.get(QUERY_KEYS.roleTab)
    ? fulfillmentRelations.find((item) => item.stage.stage === activeSearchParams.get(QUERY_KEYS.roleStage))
    : null
  const relationFilters = useMemo(() => readDevFlowRelationFilters(activeSearchParams), [activeSearchParams])
  const chainProjection = useMemo(
    () => stageRelation ? projectFulfillmentRelations(catalog, stageRelation, relationFilters, activeSearchParams.get(QUERY_KEYS.relationAction))
      : catalog && readingContext ? projectChainRelations(catalog, readingContext.chainKey, readingContext.nodeKey, taskScoped ? {} : relationFilters, taskScoped ? null : activeSearchParams.get(QUERY_KEYS.relationAction))
        : catalog && !taskScoped ? projectAllActionRelations(catalog, allRelationActions, relationFilters) : null,
    [catalog, readingContext, stageRelation, activeSearchParams, taskScoped, allRelationActions, relationFilters]
  )
  const keepRuleSelection = catalog && rulesPage && !taskScoped && !activeSearchParams.get(QUERY_KEYS.relationAction) && relationFiltersActive(relationFilters)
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
    if (
      !catalog ||
      !valid ||
      !customerReviewReady ||
      (taskScoped && taskId && !readingContext)
    ) {
      return null
    }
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
    taskScoped,
    taskId,
    valid,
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
    if (!catalog || !valid || viewRoute !== location.pathname) return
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
    // The map is only a reference. Runtime selection comes from the persisted task link.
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
    updateParams,
    valid,
    view,
    defaultView,
    viewRoute,
    location.pathname,
  ])

  const selectTask = (nextTaskId, task, targetView) => {
    taskSelectionRef.current = String(nextTaskId)
    setSelectedTask(task || null)
    setTaskDraft(cleanText(task?.task_name) || String(nextTaskId))
    updateParams({
      [QUERY_KEYS.taskId]: String(nextTaskId),
      ...(targetView
        ? {
            [QUERY_KEYS.view]: targetView,
            [QUERY_KEYS.process]: null,
            [QUERY_KEYS.processNode]: null,
            [QUERY_KEYS.taskFilter]: null,
            [QUERY_KEYS.taskGroup]: null,
          }
        : {}),
    })
  }
  const clearTask = (keyword = '') => {
    taskSelectionRef.current = ''
    setSelectedTask(null)
    setTaskDraft(keyword)
    workspace?.rememberView(null)
    updateParams({
      [QUERY_KEYS.view]: 'tracking',
      [QUERY_KEYS.taskId]: null,
      [QUERY_KEYS.taskFilter]: null,
      [QUERY_KEYS.taskGroup]: null,
    })
  }
  const returnFrames = location.state?.flowReturnFrames || []
  const restoreFrame = readingRestoreRef.current || location.state?.flowRestoreFrame
  useLayoutEffect(() => {
    const frame = readingRestoreRef.current || location.state?.flowRestoreFrame
    if (!frame || catalogState.status !== 'ready') return undefined
    readingRestoreRef.current = null
    if (frame.ruleDisclosures) {
      for (const details of pageRef.current.querySelectorAll('[data-rule-disclosure]')) {
        details.open = frame.ruleDisclosures.includes(details.dataset.ruleDisclosure)
      }
    }
    // Async task reads and diagrams can grow after navigation has rendered.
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
      const pending = [...pageRef.current.querySelectorAll('[data-mermaid-status="loading"], [data-graph-status="loading"]')]
        .some((element) => element.getClientRects().length)
      if (!pending && restoreDevReadingPosition(frame)) stop()
    }
    observer.observe(pageRef.current)
    contentObserver.observe(pageRef.current, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mermaid-status', 'data-graph-status'] })
    inputs.forEach((event) => window.addEventListener(event, stop, true))
    restore()
    return stop
  }, [location.key, location.state?.flowRestoreFrame, catalogState.status])
  const captureReadingFrame = (returnFocusLabel) => {
    const active = document.activeElement
    return {
      pathname: location.pathname,
      search: activeSearchParams.toString(),
      hash: location.hash,
      label: VIEW_META[view]?.label || '上一层',
      scroll: window.scrollY,
      focus: returnFocusLabel || (active?.getAttribute('aria-label') || active?.textContent || '').trim(),
      taskScoped,
      draft: taskDraft,
      ...(rulesPage ? {
        ruleDisclosures: [...pageRef.current.querySelectorAll('[data-rule-disclosure][open]')].map((details) => details.dataset.ruleDisclosure),
        graphViewport: ruleGraphViewportRef.current?.read(),
      } : {}),
    }
  }
  const rememberView = workspace?.rememberView
  const tool = workspace?.currentTool?.tool
  const taskFilter = activeSearchParams.get(QUERY_KEYS.taskFilter)
  const taskStage = activeSearchParams.get(QUERY_KEYS.taskGroup)
  // 浏览器后退会直接卸载当前视图。核对成功后只记住定位条件，清空或切换账号时释放。
  useEffect(() => {
    if (!checking || !taskId || !valid || needsERP || String(selectedTask?.id) !== taskId || !tool) return
    const position = new URLSearchParams({ view, task_id: taskId })
    if (taskFilter) position.set(QUERY_KEYS.taskFilter, taskFilter)
    if (taskStage) position.set(QUERY_KEYS.taskGroup, taskStage)
    rememberView({ tool, position })
  }, [checking, taskId, valid, needsERP, selectedTask?.id, tool, view, taskFilter, taskStage, rememberView])
  const backToReading = () => {
    const previous = returnFrames.at(-1)
    readingRestoreRef.current = previous
    navigate({ pathname: previous.pathname, search: previous.search ? `?${previous.search}` : '', hash: previous.hash || '' }, {
      state: {
        ...location.state,
        flowReturnFrames: returnFrames.slice(0, -1),
        flowTaskContext: previous.taskScoped,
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
        key === QUERY_KEYS.taskId ||
        key === QUERY_KEYS.chain ||
        key === QUERY_KEYS.node
      ) {
        nextPatch[key] = value
      }
    }
    if (options.global) {
      [...FLOW_READING_CONTEXT_KEYS, QUERY_KEYS.role, QUERY_KEYS.relationMachine, QUERY_KEYS.relationPermission].forEach((key) => {
        nextPatch[key] = null
      })
    }
    if (options.freshLookup) {
      // Only the map starts a blank lookup. Definition search explicitly
      // hands its keyword to the same task finder.
      setTaskDraft('')
      nextPatch[QUERY_KEYS.taskId] = null
      nextPatch[QUERY_KEYS.taskFilter] = null
      nextPatch[QUERY_KEYS.taskGroup] = null
    }
    const frame = captureReadingFrame(options.returnFocusLabel)
    const frames = options.main
      ? []
      : options.replaceTool
        ? returnFrames
        : [...returnFrames, frame]
    const nextState = {
      ...location.state,
      flowRuleViews: {
        ...location.state?.flowRuleViews,
        ...(DEV_BUSINESS_RULE_VIEWS.includes(view) ? { [view]: frame } : {}),
      },
      flowReturnFrames: frames,
      flowRestoreFrame: null,
      flowTaskContext: options.global
        ? false
        : options.main && ['chain', 'tracking'].includes(nextView)
          ? nextView === 'tracking'
          : nextView === 'chain'
            ? false
            : frame.taskScoped,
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
      navigate({ pathname: nextPathname, search: `?${patchParams(activeSearchParams, nextPatch)}` }, { state: nextState })
    } else updateParams(nextPatch, { state: nextState })
  }
  const clearChainContext = () => {
    updateParams(
      {
        [QUERY_KEYS.chain]: null,
        [QUERY_KEYS.node]: null,
        ...Object.fromEntries(
          [...FLOW_READING_CONTEXT_KEYS, QUERY_KEYS.role, QUERY_KEYS.relationMachine, QUERY_KEYS.relationPermission].map((key) => [key, null])
        ),
      },
      { state: { ...location.state, flowTaskContext: false } }
    )
  }
  const openGlobalDefinitionView = (nextView, patch = {}) =>
    openView(
      nextView,
      {
        [QUERY_KEYS.chain]: null,
        [QUERY_KEYS.node]: null,
        ...patch,
      },
      { global: true }
    )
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
  const ruleTools = catalog ? (
    <section className="erp-dev-flow-rule-tools" aria-label="当前规则范围">
      {!taskScoped ? <BusinessRelationFilters
        catalog={catalog}
        actions={ruleRelationActions}
        filters={relationFilters}
        onChange={(patch) => setSearchParams((previous) => patchDevFlowRelationFilters(previous, patch), { state: location.state })}
      /> : null}
      {ruleScopeLabel ? <span data-chain-projection-context={chainProjection.chain?.key || 'all'}>{ruleScopeLabel}</span> : null}
      {chainProjection ? <Button type="text" onClick={clearChainContext}>查看全部定义</Button> : null}
      {activeSearchParams.has(QUERY_KEYS.relationAction) ? <Button type="text" onClick={() => updateParams({ [QUERY_KEYS.relationAction]: null, [QUERY_KEYS.flow]: null, [QUERY_KEYS.state]: null, [QUERY_KEYS.transition]: null })}>查看本环节全部动作</Button> : null}
    </section>
  ) : null

  const renderView = () => {
    if (!catalog) {
      return null
    }
    if (needsERP) return <ERPReadingEntry finance={financialRecords} params={activeSearchParams} />
    if (checking && !taskId) return null
    if (needsTaskDetail) {
      return taskRead?.taskId === taskId && taskRead.status === 'error' ? (
        <Alert showIcon type="error" message="任务读取失败" description={taskRead.error} action={<Button onClick={() => setTaskReadRevision((value) => value + 1)}>重试</Button>} />
      ) : <div className="erp-dev-flow-loading" role="status"><Spin />正在读取当前任务…</div>
    }
    if (
      ['states', 'facts'].includes(view) &&
      taskScoped &&
      taskId &&
      !readingContext
    ) {
      return (
        <Empty description="当前任务尚未关联唯一业务定义">
          <Button onClick={() => openView('tracking', {}, { main: true })}>
            定位当前任务
          </Button>
          <Button onClick={clearChainContext}>查看全部定义</Button>
        </Empty>
      )
    }
    if (view === 'chain') {
      if (overviewSelected) {
        return (
          <BusinessChainOverviewView
            catalog={catalog}
            taskId={taskId}
            selectedTask={selectedTask}
            onOpenView={openView}
          />
        )
      }
      if (!chain || !node) return null
      return (
        <BusinessChainView
          key={chain.key}
          catalog={catalog}
          chain={chain}
          node={node}
          focusNode={Boolean(searchParams.get(QUERY_KEYS.node))}
          taskId={taskId}
          selectedTask={selectedTask}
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
          onOpenView={openView}
        />
      )
    }
    if (view === 'finance_records') {
      return <FinanceTraceView key={sessionRevision} factID={Number(activeSearchParams.get(QUERY_KEYS.financeFact)) || null} onSelectFact={(id) => updateParams({ [QUERY_KEYS.financeFact]: id == null ? null : String(id) })} />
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
    if (view === 'tracking') {
      return (
        <BusinessChainInstanceView
          taskId={taskId}
          onSelectTask={selectTask}
          onTaskLoaded={setSelectedTask}
        />
      )
    }
    if (view === 'workflow') {
      return (
        <WorkflowView
          projection={chainProjection}
          taskId={taskId}
          selectedTask={selectedTask}
          onClearChainContext={clearChainContext}
        />
      )
    }
    if (view === 'runtime' || view === 'processes') {
      return (
        <RuntimeView
          catalog={catalog}
          projection={chainProjection}
          definition={definition}
          taskId={view === 'processes' ? '' : taskId}
          selectedTask={view === 'processes' ? null : selectedTask}
          onSelectDefinition={(key) =>
            updateParams({ [QUERY_KEYS.process]: key ?? '', [QUERY_KEYS.processNode]: null })
          }
          selectedNodeKey={activeSearchParams.get(QUERY_KEYS.processNode)}
          onSelectNode={view === 'processes' ? (key) => updateParams({ [QUERY_KEYS.processNode]: key }) : undefined}
          onOpenState={approvalState ? () => openView('states', { [QUERY_KEYS.flow]: approvalState.key }, { returnFocusLabel: '查看状态规则' }) : undefined}
          initialGraphViewport={restoreFrame?.graphViewport}
          graphViewportRef={ruleGraphViewportRef}
          onClearChainContext={clearChainContext}
          onBrowseDefinitions={() => openGlobalDefinitionView('processes')}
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

  const previousCheck = workspace?.previousView?.position
  const previous = returnFrames.at(-1)
  const referenceStage = fulfillmentRelations.find(({ stage }) => stage.stage === activeSearchParams.get(QUERY_KEYS.roleStage))?.stage
  const reference = checking
    ? flowCheckReference(activeSearchParams, chain, fulfillmentRelations, previous?.sourceContext?.flowCheck)
    : chain ? [chain.label, requestedNodeKey && node?.label].filter(Boolean).join(' / ') : referenceStage?.label
  return (
    <div
      ref={pageRef}
      className="erp-dev-flow-state-page erp-dev-workspace-page"
      data-dev-flow-state-observatory
      data-catalog-status={catalogState.status}
      data-flow-print-current={printingCurrent || undefined}
    >
      <DevPageNav onActiveRouteClick={checking ? () => navigate(DEV_FLOW_EXPLORER_ROUTE) : undefined} />
      <DevPageHeader
        className="erp-dev-flow-header"
        navigation={view === 'chain' ? <BusinessMapViewSwitch value="fulfillment" /> : null}
        title={<Title level={1}>{rulesPage ? '规则与事实' : DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]}</Title>}
        tools={(
          <div
            className="erp-dev-flow-header__actions"
            role="group"
            aria-label={rulesPage ? '规则视图工具' : '流程探索工具'}
          >
            <Button
              aria-label="搜索定义"
              title={compactMapTools ? '搜索定义' : undefined}
              icon={compactMapTools ? <FileSearchOutlined /> : undefined}
              onClick={() => setDefinitionSearchOpen(true)}
            >
              {compactMapTools ? null : '搜索定义'}
            </Button>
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
              <Button aria-label="导出" title={compactMapTools ? '导出' : undefined} icon={<ExportOutlined />} loading={printingCustomer}>
                {compactMapTools ? null : <>导出 <DownOutlined /></>}
              </Button>
            </Dropdown>
          </div>
        )}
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
      {valid && catalog && checking ? (
        <>
          <div className="erp-dev-flow-reading-context">
            <strong>按单核对</strong>
            {reference ? <span className="erp-dev-flow-context-path">参考范围 · {reference}</span> : null}
            {selectedTask && String(selectedTask.id) === taskId ? (
              <Button type="link" href={workflowTaskLinkPath(taskId)} target="_blank" rel="noopener noreferrer">
                在 ERP 查看任务链
              </Button>
            ) : null}
          </div>
          {!needsERP && (
            <TaskFinder
              key={`finder-${sessionRevision}-${finderRevision}`}
              draft={taskDraft}
              onDraftChange={setTaskDraft}
              onClearTask={clearTask}
              onSelectTask={(id, task) => selectTask(id, task, 'runtime')}
              taskId={taskId}
            />
          )}
          {!needsERP && !taskId && previousCheck && !requestedNodeKey ? (
            <Button onClick={() => updateParams(Object.fromEntries(previousCheck))}>继续上次核对</Button>
          ) : null}
          {!needsERP && taskId ? (
            <DevTaskNav
              compact
              level="secondary"
              ariaLabel="关联信息类型"
              items={TRACKING_VIEWS}
              value={view}
              onChange={(key) => openView(key, {}, { replaceTool: true })}
            />
          ) : null}
        </>
      ) : null}
      <Drawer
        title="搜索定义"
        width={860}
        open={definitionSearchOpen}
        onClose={() => setDefinitionSearchOpen(false)}
        destroyOnHidden
      >
        {catalog ? (
          <DefinitionSearch
            catalog={catalog}
            onOpenTaskLookup={(keyword) => {
              setDefinitionSearchOpen(false)
              if (checking) {
                setFinderRevision((value) => value + 1)
                clearTask(cleanText(keyword))
              } else {
                setTaskDraft(cleanText(keyword))
                openView('tracking')
              }
            }}
            onOpen={(item) => {
              setDefinitionSearchOpen(false)
              if (item.type === 'chain') {
                openView('chain', {
                  [QUERY_KEYS.chain]: item.key,
                  [QUERY_KEYS.node]: item.nodeKey || null,
                  ...Object.fromEntries(
                    FLOW_READING_CONTEXT_KEYS.map((key) => [key, null])
                  ),
                })
              } else if (item.type === 'runtime') {
                openGlobalDefinitionView('processes', {
                  [QUERY_KEYS.process]: item.key,
                })
              } else if (item.type === 'facts') {
                openGlobalDefinitionView('facts', {
                  [QUERY_KEYS.fact]: item.key,
                })
              } else if (item.type === 'states') {
                openGlobalDefinitionView('states', {
                  [QUERY_KEYS.flow]: item.key,
                  [QUERY_KEYS.state]: null,
                })
              } else openGlobalDefinitionView('workflow')
            }}
          />
        ) : null}
        <section className="erp-dev-reading-section erp-dev-flow-concepts">
          <h3>概念与数据边界</h3>
          <MemoryStrip />
        </section>
      </Drawer>
      <Modal
        title="客户校对稿"
        open={customerExportOpen}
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
          {taskScoped && taskId && !readingContext
            ? '当前任务尚未关联唯一业务链，暂不能导出校对稿。'
            : `导出范围：${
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
          note="按所选客户配置生成设计校对稿；实际运行结果请导出当前视图。"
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
        hidden={Boolean(checking && !taskId && !needsERP && valid && catalog)}
      >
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
                    setSearchParams(
                      new URLSearchParams({
                        view: 'chain',
                        chain: catalog.businessChainOverview.key,
                      }),
                      { replace: true }
                    )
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
