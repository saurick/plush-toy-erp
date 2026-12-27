import { lazy, Suspense, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import WorkbenchViewSwitch from '../WorkbenchViewSwitch.jsx'
import { WorkbenchToolbar, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { returnToDevReadingSource } from '../DevReadingNavigation.jsx'
import { modelReadingTarget, modelWorkspaceViews, sceneURL, workspaceURL } from '../../config/devModelWorkspace.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import {
  DEV_FLOW_DEFAULT_SCENE,
  DEV_STATUS_FLOWS_ROUTE,
  devFlowExplorerChainURL,
  devFlowExplorerLibraryURL,
} from '../../config/devRoutes.mjs'
import { PURCHASE_CHAIN_KEY } from '../../config/devPurchaseChainContracts.mjs'

const standalone = Boolean(import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT || import.meta.env.PLUSH_STANDALONE_WORKBENCH)
const Material = lazy(() => import('./ProductionMaterialReadback.jsx'))
const Receipt = lazy(() => import('./PurchaseChainReceiptReadback.jsx'))
const documents = [
  { value: 'receipt', label: '收货单核对' },
  { value: 'material', label: '生产齐套核对' },
]

function DocumentCheck({ initial }) {
  const [tab, setTab] = useState(initial)
  return (
    <div className="erp-model-stack">
      <SlidingTabList boxed aria-label="单据类型" horizontalScroll options={documents} value={tab} onChange={setTab} />
      <Suspense fallback={<p role="status">正在加载核对内容…</p>}>
        {tab === 'receipt' ? <Receipt /> : <Material />}
      </Suspense>
    </div>
  )
}

// 窄栏仍显示同一组入口；缩短可见文字时保留完整的可访问名称。
function viewOption(value, prefix, name, suffix) {
  const full = prefix + name + suffix
  return {
    value,
    'aria-label': full,
    label: <span title={full}><span className="erp-dev-view-qualifier">{prefix}</span>{name}<span className="erp-dev-view-qualifier">{suffix}</span></span>,
  }
}

const views = [
  viewOption('nodes', '建模', '目录', ` (${modelLibrary.nodes.length})`),
  viewOption('process', '', '流程', '编排与验证 (BPMN)'),
  viewOption('atlas', '业务', '地图', '与订单履约'),
  viewOption('versions', '', '版本', '对比'),
]
const sections = {
  nodes: ['nodes', 'directory'],
  process: ['scene', 'process', 'compose', 'checks'],
  atlas: ['atlas', 'flow', 'fulfillment', 'handoffs'],
}
const sectionLabels = {
  nodes: '清单浏览',
  directory: '全库检索',
  process: '闭环与反例',
  atlas: '履约总图',
  scene: '业务场景',
  flow: '链路图',
  fulfillment: '订单履约',
}
const parentSection = {
  drawing: 'compose',
  connections: 'compose',
  receipt: 'process',
  batch: 'process',
  cycle: 'scene',
}
function mainView(value) {
  const section = parentSection[value] || value
  return Object.keys(sections).find((key) => sections[key].includes(section)) || value
}

function sectionTarget(next, chain, current) {
  const scope = modelLibrary.chainDefinitions.has(chain) ? chain : null
  if (next === 'nodes') return devFlowExplorerLibraryURL()
  if (next === 'flow') return devFlowExplorerChainURL(scope || 'all')
  if (next === 'fulfillment') return DEV_STATUS_FLOWS_ROUTE
  if (next === 'scene') return sceneURL(current === 'cycle' ? DEV_FLOW_DEFAULT_SCENE : scope || PURCHASE_CHAIN_KEY)
  if (next === 'process') return workspaceURL(next, scope === DEV_FLOW_DEFAULT_SCENE ? scope : null)
  if (next === 'drawing') return workspaceURL(next, scope || DEV_FLOW_DEFAULT_SCENE)
  return workspaceURL(next, ['compose', 'checks', 'handoffs', 'versions'].includes(next) ? scope : null)
}

// 工具栏随画布重挂载，等目标页签真正选中后再接回键盘焦点。
function ModelTabs({ focusTarget, id, value, options, ...props }) {
  const selectedId = `${id}-${value}`
  useLayoutEffect(() => {
    if (focusTarget.current !== selectedId) return
    focusTarget.current = null
    if (document.activeElement === document.body) {
      document.getElementById(selectedId)?.focus({ preventScroll: true })
    }
  }, [focusTarget, selectedId])
  return (
    <SlidingTabList
      {...props}
      boxed
      horizontalScroll
      value={value}
      options={options.map((option) => ({ ...option, tabId: `${id}-${option.value}` }))}
      onClickCapture={(event) => {
        const tab = event.target.closest('[role="tab"]')
        focusTarget.current = event.detail === 0 && tab === document.activeElement && (tab.id !== selectedId || props.onReselect)
          ? tab.id : null
      }}
    />
  )
}

// 复用同一个导航控件，跨画布和履约页保留焦点、指示条与各视图位置。
export function BusinessMapNavigation({ session }) {
  const prefix = useId()
  const focusTarget = useRef(null)
  const [host] = useState(() => document.createElement('div'))
  const [active, setActive] = useState(null)
  const group = sections[active?.value]
  const section = parentSection[active?.section] || active?.section
  const modelTopic = group && (
    <ModelTabs
      id={`${prefix}-topic`}
      focusTarget={focusTarget}
      aria-label="建模内容"
      value={section}
      options={group.map((value) => ({ value, label: sectionLabels[value] || modelWorkspaceViews[value] }))}
      onChange={(value) => active.change(value, true)}
      onReselect={section !== active.section ? () => active.change(section, true) : undefined}
    />
  )
  const compositionTools = section === 'compose' && (
    <ModelTabs
      id={`${prefix}-tool`}
      focusTarget={focusTarget}
      aria-label="编排工具"
      value={active.section}
      options={['compose', 'drawing', 'connections'].map((value) => ({
        value, label: value === 'compose' ? '候选方案' : modelWorkspaceViews[value],
      }))}
      onChange={(value) => active.change(value, true)}
    />
  )
  const [plans, setPlans] = useState(session?.current?.plans || {})
  const [modelSearch, setModelSearch] = useState(session?.current?.modelSearch || {})
  const [drawings, setDrawings] = useState(session?.current?.drawings || {})
  useLayoutEffect(() => {
    if (session) session.current = { plans, modelSearch, drawings }
  }, [session, plans, modelSearch, drawings])
  return (
    <>
      <Outlet
        context={{ host, setActive, modelTopic, compositionTools, plans, setPlans, modelSearch, setModelSearch, drawings, setDrawings }}
      />
      {active && createPortal(<ViewOptions active={active} />, host)}
    </>
  )
}

// 专题与当前视图共用导航状态，和该专题的筛选、操作排在一起。
export function BusinessMapToolbar({ actions, ...props }) {
  const { modelTopic, compositionTools } = useOutletContext() || {}
  return <WorkbenchToolbar {...props} view={modelTopic} actions={compositionTools || actions} />
}

export default function BusinessMapViewSwitch({ id, value, chain, node }) {
  const slot = useRef(null)
  const { host, setActive } = useOutletContext()
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const current = mainView(value)
  const [open, setOpen] = useState(false)
  const focus = useWorkbenchPanelFocus()
  useLayoutEffect(() => {
    slot.current.append(host)
    return () => {
      host.remove()
      setActive(null)
    }
  }, [host, setActive])
  const change = useCallback(
    (next, secondary = false) => {
      const positions = { ...state?.businessMapPositions }
      const frame = { pathname, search, hash, view: value }
      positions[current] = frame
      positions[`section:${value}`] = frame
      const previous = secondary ? positions[`section:${next}`] : positions[next]
      // 主视图记住上次查看的子页，子页各自保留对象、筛选和页码。
      const target = previous && next !== value
        ? { pathname: previous.pathname, search: previous.search, hash: previous.hash }
        : next === 'nodes' && value === 'scene' && node
          ? devFlowExplorerLibraryURL({ node })
          : sectionTarget(next, next === 'flow' && value !== 'fulfillment' ? state?.businessMapChain : chain || state?.businessMapChain, value)
      navigate(modelReadingTarget(target), {
        state: {
          ...state,
          businessMapPositions: positions,
          businessMapChain: value === 'scene' || value === 'flow' ? chain : state?.businessMapChain,
          flowGraph: previous?.view === 'flow',
          flowScene: previous?.view === 'scene',
        },
        preventScrollReset: true,
      })
    },
    [chain, current, hash, navigate, node, pathname, search, state, value]
  )
  useLayoutEffect(() => {
    setActive({ value: current, change, section: value })
  }, [current, change, value, setActive])
  return (
    <>
      {state?.flowReturnFrames?.length > 0 && (
        <ToolbarButton onClick={() => returnToDevReadingSource(navigate, state)}>返回</ToolbarButton>
      )}
      <div className="erp-dev-model-navigation">
        <div id={id} ref={slot} className="erp-dev-map-views" />
        {!standalone && (
          <>
            <ToolbarButton
              aria-label="单据核对"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={(event) => {
                focus.remember(event.currentTarget)
                setOpen(true)
              }}
            >
              单据核对
            </ToolbarButton>
            <AppPanel
              title="单据核对"
              width="min(860px, 100vw)"
              open={open}
              destroyOnHidden
              onClose={() => {
                focus.close()
                setOpen(false)
              }}
              afterOpenChange={focus.afterOpenChange}
            >
              {open && <DocumentCheck initial={chain === DEV_FLOW_DEFAULT_SCENE ? 'material' : 'receipt'} />}
            </AppPanel>
          </>
        )}
      </div>
    </>
  )
}
function ViewOptions({ active }) {
  return (
    <WorkbenchViewSwitch
      className="erp-dev-workspace-tool-views"
      aria-label="业务地图视图"
      value={active.value}
      options={views}
      onChange={(value) => active.change(value)}
    />
  )
}
