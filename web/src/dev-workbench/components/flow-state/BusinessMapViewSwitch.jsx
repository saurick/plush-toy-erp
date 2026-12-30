import { lazy, Suspense, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import WorkbenchViewSwitch from '../WorkbenchViewSwitch.jsx'
import { WorkbenchToolbar, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
import { returnToDevReadingSource } from '../DevReadingNavigation.jsx'
import { modelReadingTarget, modelWorkspaceViews, sceneURL, workspaceURL } from '../../config/devModelWorkspace.mjs'
import { MODEL_VIEWS } from '../../config/devWorkspaceTools.mjs'
import { modelLibrary } from '../../config/devModelLibrary.mjs'
import {
  DEV_FLOW_DEFAULT_SCENE,
  DEV_FLOW_EXPLORER_ROUTE,
  devFlowExplorerChainURL,
  devFlowExplorerLibraryURL,
} from '../../config/devRoutes.mjs'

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
const views = MODEL_VIEWS.map(({ value, label }) => {
  const short = { atlas: '全景', process: '业务链', nodes: '字典', versions: '版本' }[value]
  const [before, after] = label.split(short)
  return {
    value,
    'aria-label': label,
    label: <span title={label}><span className="erp-dev-view-qualifier">{before}</span>{short}<span className="erp-dev-view-qualifier">{after}</span></span>,
  }
})
const sections = {
  atlas: ['atlas', 'handoffs'],
  process: ['scene', 'flow'],
}
const sectionLabels = {
  scene: '阶段路线',
  flow: '节点拓扑',
}
const parentSection = {
  process: 'scene',
  checks: 'scene',
  connections: 'scene',
  receipt: 'scene',
  batch: 'scene',
  cycle: 'scene',
}
function mainView(value) {
  const section = parentSection[value] || value
  return Object.keys(sections).find((key) => sections[key].includes(section)) || value
}

function sectionTarget(next, chain, current) {
  const scope = modelLibrary.chainDefinitions.has(chain) ? chain : null
  if (next === 'nodes') return devFlowExplorerLibraryURL()
  if (next === 'flow') return devFlowExplorerChainURL(scope || DEV_FLOW_DEFAULT_SCENE)
  if (next === 'scene') return sceneURL(current === 'cycle' ? DEV_FLOW_DEFAULT_SCENE : scope || DEV_FLOW_DEFAULT_SCENE)
  if (next === 'atlas') return DEV_FLOW_EXPLORER_ROUTE
  return workspaceURL(next, ['handoffs', 'versions'].includes(next) ? scope : null)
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
export function BusinessMapNavigation() {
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
      options={group.map((value) => {
        const label = sectionLabels[value] || modelWorkspaceViews[value]
        const count = label.match(/^\d+ (?:环节|链)/u)?.[0] || ''
        return {
          value,
          'aria-label': label,
          label: count ? <span title={label}><span className="erp-map-count">{count}</span>{label.slice(count.length)}</span> : label,
        }
      })}
      onChange={(value) => active.change(value, true)}
      onReselect={section !== active.section ? () => active.change(section, true) : undefined}
    />
  )
  return (
    <>
      <Outlet
        context={{ host, setActive, modelTopic }}
      />
      {active && createPortal(<ViewOptions active={active} />, host)}
    </>
  )
}

// 专题与当前视图共用导航状态，和该专题的筛选、操作排在一起。
export function BusinessMapToolbar({ view, lenses, ...props }) {
  const { modelTopic } = useOutletContext() || {}
  const topics = modelTopic || view
  return <WorkbenchToolbar {...props} compactCanvas={Boolean(lenses)} view={lenses ? <>{topics}{lenses.lensControls}</> : topics} />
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
    (view, secondary = false) => {
      const next = !secondary && view === 'process' ? 'scene' : view
      const positions = { ...state?.businessMapPositions }
      const frame = { pathname, search, hash, view: value, chain }
      positions[`section:${value}`] = frame
      const saved = positions[`section:${next}`]
      // 字典引用的动作和对比版本可能属于其他链，不改变正在推演的业务链。
      const businessMapChain = current === 'process' || value === 'atlas'
        ? chain || state?.businessMapChain
        : state?.businessMapChain
      const scope = next === 'versions'
        ? (current === 'process' && chain) || null
        : next === 'scene' ? businessMapChain || chain : chain || businessMapChain
      const restore = next === 'versions'
        ? Boolean(scope)
        : secondary || next === 'atlas' || next === 'scene' || (next === 'nodes' && !node)
      const previous = restore && (next === 'atlas' || !scope || saved?.chain === scope || next === 'nodes') ? saved : null
      // L1 从阶段图进入，同一条链保留上次选中的环节。
      const target = previous && next !== value
        ? { pathname: previous.pathname, search: previous.search, hash: previous.hash }
        : next === 'nodes' && value === 'scene' && node
          ? devFlowExplorerLibraryURL({ node })
          : sectionTarget(next, scope, value)
      navigate(modelReadingTarget(target), {
        state: {
          ...state,
          businessMapPositions: positions,
          businessMapChain,
          flowGraph: previous?.view === 'flow',
          startTopology: next === 'flow' && !previous,
          flowScene: previous?.view === 'scene',
        },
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
      onReselect={active.value === 'process' && active.section !== 'scene' ? () => active.change('scene') : undefined}
    />
  )
}
