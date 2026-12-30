import React, { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Typography } from 'antd'
import { useLocation } from 'react-router-dom'
import {
  ArrowRightOutlined,
  BranchesOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { ConnectionPath, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkflowTaskDiscoveryCatalog } from '@/common/consts/workflowTaskDiscovery.generated.mjs'
import { bpmnPathTypes } from '@/common/components/diagram/diagramConnections.mjs'
import { bpmnSymbolTypes } from './BpmnLegend.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import DevPageHeader from '../DevPageHeader.jsx'
import { DevReadingReturn } from '../DevReadingNavigation.jsx'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import { ACTION_MAPPING_PANEL, PRODUCTION_SCENE, SCENE_PANELS, planReviewActions, sceneRoleLanes } from '../../config/devBusinessScenes.mjs'
import BusinessScenarioMapCanvas from './BusinessScenarioMapCanvas.jsx'
import BusinessSceneLanes, { RoleMatrix } from './BusinessSceneLanes.jsx'
import { NodeFlow } from './BusinessNodeFlow.jsx'
import { ProductionHandoffDiagram } from './BusinessConnectionRules.jsx'
import { connectionCaption, scenePorts } from '../../config/devBusinessComposition.mjs'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessMapViewSwitch, { BusinessMapToolbar } from './BusinessMapViewSwitch.jsx'
import BusinessFlowProposal from './BusinessFlowProposal.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import PurchaseFlowReceipt, { purchaseScenes } from './PurchaseFlowReceipt.jsx'
import FormulaRefBadge from '../FormulaRefBadge.jsx'
import { scenePair } from '../../config/devModelFormulas.mjs'
import FlowQuantitySteps from './FlowQuantitySteps.jsx'
import { layoutScenarioRoute, scenarioWireLabel, SCENE_ROUTE_ARROW_SIZE } from './businessScenarioMapLayout.mjs'
import './businessScenarioMap.css'

const reworkExample = [
  ['step:finished_goods_lot:creates_fact_draft:production_rework', '登记返工'],
  ['step:production_rework:calls_domain_command:verified_production_rework', '仓库实点'],
  ['step:verified_production_rework:reworks:wip_batch', '确认扣回'],
  ['action:wip_batch:posts_fact:production_completion:post', '补制入库'],
]

function ReworkExample({ section, row, select }) {
  return (
    <FlowQuantitySteps
      heading="返工与补制"
      activeId={row.id}
      items={reworkExample.map(([id, label]) => ({
        id,
        label,
        target: section.rows.find((action) => action.id === id),
      }))}
      onSelect={(action) => select(section, action)}
    />
  )
}

function Stage({ item, section, select, detailId, parent, column, destination }) {
  const { branch } = item
  const description = React.useId()
  return (
    <button
      type="button"
      className="erp-scene__stage"
      data-stage={item.key}
      data-route-role={item.routeRole}
      data-graph-node={column ? item.key : undefined}
      data-side={branch?.side || 'main'}
      data-source={item.key === section.branch?.at || undefined}
      data-destination={item.key === section.branch?.next || undefined}
      style={column ? { '--scene-column': column } : undefined}
      aria-pressed={item === section}
      aria-controls={detailId}
      aria-describedby={parent ? description : undefined}
      onClick={() => select(item)}
    >
      <strong>{item.title}</strong>
      <span className="erp-scene__hint"><b>{item.routeLabel}</b><br />{item.hint}</span>
      {column && <span className="erp-scene__subprocess" aria-hidden="true">+</span>}
      {parent && (
        <span id={description} hidden>
          {[parent.title, branch.outcome, destination?.title].filter(Boolean).join(' → ')}
        </span>
      )}
    </button>
  )
}

// Cards and captions share the same SVG coordinate system when the grid or font changes.
function RouteLines({ scene, section, vertical, connections }) {
  const svg = useRef(null)
  const [layout, setLayout] = useState(null)
  useLayoutEffect(() => {
    const drawing = svg.current
    const graph = drawing.parentElement
    const cards = [...graph.querySelectorAll('[data-stage]')]
    const captions = [...drawing.querySelectorAll('[data-scene-label]')]
    const measure = () => {
      const origin = drawing.getBoundingClientRect()
      if (!origin.width) return
      const boxes = Object.fromEntries(cards.map((card) => {
        const rect = card.getBoundingClientRect()
        const scale = origin.width / graph.offsetWidth
        const left = (rect.left - origin.left) / scale
        const top = (rect.top - origin.top) / scale
        const width = rect.width / scale
        const height = rect.height / scale
        return [card.dataset.stage, {
          left,
          top,
          right: left + width,
          bottom: top + height,
          x: left + width / 2,
          y: top + height / 2,
        }]
      }))
      const text = Object.fromEntries(captions.map((caption) => [caption.dataset.sceneLabel, caption.getBBox()]))
      // 仅在图下另有说明时扣除说明区。空分支行仍占网格间距，需计入整图居中。
      const lastCardBottom = Math.max(...Object.values(boxes).map(({ bottom }) => bottom))
      const height = graph.querySelector('.erp-scene__wire-captions')
        ? lastCardBottom + parseFloat(getComputedStyle(graph).paddingBottom)
        : graph.offsetHeight
      const next = layoutScenarioRoute(scene, boxes, text, { width: graph.offsetWidth, height }, vertical)
      graph.style.setProperty('--scene-content-offset', `translate(${next.offset.x}px, ${next.offset.y}px)`)
      setLayout(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(graph)
    cards.forEach((card) => observer.observe(card))
    const { fonts } = drawing.ownerDocument
    fonts?.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      fonts?.removeEventListener('loadingdone', measure)
    }
  }, [scene, vertical])

  const arrow = SCENE_ROUTE_ARROW_SIZE
  const unplaced = layout ? scene.branches.filter(({ key }) => !layout.positions[key]) : []
  return (
    <>
      <svg ref={svg} className="erp-scene__wires" aria-label="业务链阶段连线">
        {layout?.wires.map(({ from, to, kind, d }) => (
          <ConnectionPath
            key={`${from}:${to}`}
            edge={connections.byId.get(`${from}:${to}`)}
            d={d}
            size={arrow}
            data-scene-wire={kind}
            data-from={from}
            data-to={to}
            data-active={section.key === from || section.key === to || undefined}
          />
        ))}
        {scene.branches.map((item) => {
          const { key, branch } = item
          const edge = connections.byId.get(branch.next ? `${key}:${branch.next}` : `${branch.at}:${key}`)
          const position = layout?.positions[key]
          const leader = position?.leader
          return (
            <ConnectionTarget key={key} data-kind={branch.next ? 'resume' : 'branch'} edgeKey={edge.key} style={{ color: edge.pathColor }}>
              {leader && <line className="erp-scene__label-leader" x1={leader[0][0]} y1={leader[0][1]} x2={leader[1][0]} y2={leader[1][1]} />}
              <g transform={position && `translate(${position.translate.join(' ')})`} visibility={position ? undefined : 'hidden'}>
                {position && <rect {...position.frame} rx="6" />}
                <text data-scene-label={key}>{scenarioWireLabel(item)}</text>
              </g>
            </ConnectionTarget>
          )
        })}
      </svg>
      {unplaced.length > 0 && (
        <ul className="erp-scene__wire-captions" aria-label="连线说明">
          {unplaced.map((item) => (
            <li key={item.key}><strong>{item.title}</strong> · {scenarioWireLabel(item)}</li>
          ))}
        </ul>
      )}
    </>
  )
}

const scenePaths = {
  ...bpmnPathTypes,
  condition: { ...bpmnPathTypes.condition, flowOrigin: 'conditional' },
  exception: { ...bpmnPathTypes.exception, flowOrigin: 'conditional' },
}

const nodeCategories = {
  label: '任务路线',
  types: Object.fromEntries(WorkflowTaskDiscoveryCatalog.route_roles.map(({ key, label }) => [key, {
    name: label,
    color: 'var(--scene-route-color)',
    sample: <span className="erp-scene__route-sample" aria-hidden="true" />,
  }])),
}

function sceneConnections(scene) {
  const nodes = scene.sections.map(({ key, title, routeRole }) => ({ key, label: title, symbol: 'subprocess', category: routeRole }))
  const titles = new Map(nodes.map((node) => [node.key, node.label]))
  const edges = []
  const add = (from, to, tone, label, description) => {
    const path = scenePaths[tone]
    edges.push({
      key: `${from}:${to}`,
      from,
      to,
      kind: 'main',
      tone,
      label,
      description,
      flowOrigin: path.flowOrigin,
      pathColor: path.color,
      accessibleLabel: [titles.get(from), label, titles.get(to)].join(' → '),
    })
  }
  // 余料退仓可单独办理，不会排除完工后的送检。
  const alternatives = new Set(scene.branches.filter(({ branch }) => branch.next).map(({ branch }) => branch.at))
  scene.routes.slice(1).forEach((item, i) => {
    const from = scene.routes[i].key
    add(from, item.key, alternatives.has(from) ? 'otherwise' : 'main', item.hint)
  })
  for (const { key, branch, hint } of scene.branches) {
    add(branch.at, key, branch.exception ? 'exception' : 'condition', hint, branch.outcome)
    if (branch.next) add(key, branch.next, branch.handoff ? 'handoff' : 'return', branch.outcome)
  }
  return {
    scope: scene.key,
    nodes,
    edges,
    notation: 'bpmn',
    pathTypes: scenePaths,
    symbolTypes: bpmnSymbolTypes,
    nodeCategories,
    byId: new Map(edges.map((edge) => [edge.key, edge])),
  }
}

function SceneHandoff({ handoff, onBack }) {
  const { flow, stage, key, label } = handoff
  const [selected, select] = useState(key)
  const node = flow.nodes.find((item) => item.key === selected)
  return (
    <section className="erp-workbench-stack" aria-label="场景岗位交接">
      <BpmnFlow
        flow={flow}
        stage={stage}
        label={`${label}岗位交接`}
        selectedKey={selected}
        onSelect={select}
        toolbar={(
          <WorkbenchToolbar>
            <ToolbarButton onClick={onBack}>返回场景总览</ToolbarButton>
          </WorkbenchToolbar>
        )}
      />
      <WorkbenchToolbar
        view={<strong>{node.label} · {node.role || '按登记条件办理'}</strong>}
      >
        <div aria-live="polite">{node.details.map((detail, i) => <p key={i}>{detail.text}</p>)}</div>
      </WorkbenchToolbar>
    </section>
  )
}

function Route({ scene, section, row, connections, onSelectedEdgeChange, select, detailId, handoffButton }) {
  const controls = { section, select, detailId }
  const main = `${scene.routes.length} 个环节`
  return (
    <DiagramViewer
      key={scene.key}
      renderer={BusinessScenarioMapCanvas}
      notation="bpmn"
      connectionLegend={connections}
      heading={{
        title: scene.label,
        counts: scene.branches.length ? `${main} · ${scene.branches.length} 个分支` : main,
      }}
      handoffButton={handoffButton}
      selection={section}
      selectionScope={row}
      onSelectedEdgeChange={onSelectedEdgeChange}
    >
      {(vertical, zoom) => (
        <div className="erp-scene__route" data-vertical={vertical} style={{ '--scene-steps': scene.routes.length, transform: `scale(${zoom})` }}>
          <RouteLines connections={connections} scene={scene} section={section} vertical={vertical} />
          {scene.routes.map((item, index) => (
            <Stage key={item.key} item={item} column={index + 1} {...controls} />
          ))}
          {scene.routes.map((parent, index) => {
            const branches = scene.branches.filter((item) => item.branch.at === parent.key)
            if (!branches.length) return null
            return (
              <div key={parent.key} className="erp-scene__branches" role="group" aria-label={`${parent.title}的分支`}>
                {branches.map((item) => (
                  <Stage
                    key={item.key}
                    item={item}
                    parent={parent}
                    column={index + 1}
                    destination={scene.routes.find((route) => route.key === item.branch.next)}
                    {...controls}
                  />
                ))}
              </div>
            )
          })}
        </div>
      )}
    </DiagramViewer>
  )
}

function Steps({ scene, section, row, select, composition, detailId }) {
  return (
    <TableScrollRegion useToolbar stickyHeader className="erp-scene__scroll" role="region" tabIndex={0} aria-label="场景全部步骤">
      <AppReadTable className="erp-scene__grid erp-scene__model">
        <colgroup>
          <col className="erp-scene__step-stage" />
          <col className="erp-scene__step-input" />
          <col className="erp-scene__step-action" />
          <col className="erp-scene__step-result" />
          <col />
        </colgroup>
        <thead>
          <tr>
            {['环节', '依据与输入', '办理动作与岗位', '产出或交接', '匹配来源'].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {scene.sections.flatMap((item) =>
            item.rows.map((action, index) => {
              const [input, output] = scenePorts(composition, action)
              const active = item === section && row === action
              return (
                <tr key={item.key + action.id} data-active={active} aria-controls={detailId} {...recordRowAction(() => select(item, action), { popup: false })}>
                  <td>{item.branch && <BranchesOutlined aria-label="条件分支" />} {item.title} · {index + 1}<br />{item.routeLabel}</td>
                  <td>{input}{active && action.condition && <small>{action.condition}</small>}</td>
                  <th scope="row">
                    {action.label}
                    <small><UserOutlined /> {action.roles.join('、')}</small>
                  </th>
                  <td>{action.required && '需核对 · '}{output}</td>
                  <td>
                    {action.nodeID ? '标准节点' : action.transition ? '状态转换' : '履约工序'} · {action.action}
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </AppReadTable>
    </TableScrollRegion>
  )
}

// 接口调用索引只在对照实现时加载。
const SceneActionMapping = React.lazy(() => import('./SceneActionMapping.jsx'))

function SceneLookup({ view, display, closePanel }) {
  const content = useRef(null)
  const { section, row } = view
  useLayoutEffect(() => {
    const body = content.current
    const viewport = body.parentElement
    // 停靠后列宽和行高会变化，只在查阅区内重新定位，不滚动主图。
    const reveal = () => {
      const selected = body.querySelector('.erp-scene__lanes [aria-pressed="true"], tr[data-active="true"] th')
      const active = body.querySelector('.erp-lanes__action[aria-pressed="true"]') || selected
      if (active) {
        const rect = active.getBoundingClientRect()
        viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top + (rect.height - viewport.clientHeight) / 2
      }
      if (selected) {
        const table = selected.closest('.erp-scene__scroll')
        const rect = selected.getBoundingClientRect()
        const bounds = table.getBoundingClientRect()
        if (rect.left < bounds.left + 1 || rect.right > bounds.right - 1) {
          table.scrollLeft += rect.left - bounds.left + (rect.width - table.clientWidth) / 2
        }
      }
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(body)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [display, row, section])
  return (
    <div ref={content} className="erp-scene erp-scene__lookup" data-table-scroll-scope>
      {display === 'roles' && <BusinessSceneLanes {...view} group={sceneRoleLanes(section, row)} />}
      <div className="erp-scene__heading">
        <h3>{display === 'roles' ? '全链岗位分工' : view.scene.label}</h3>
        <div data-table-scroll-toolbar />
      </div>
      {display === ACTION_MAPPING_PANEL.value ? (
        <React.Suspense fallback={<span role="status">正在读取动作对应关系…</span>}>
          <SceneActionMapping key={view.scene.key} {...view} select={closePanel} />
        </React.Suspense>
      ) : display === 'roles' ? <RoleMatrix {...view} select={closePanel} /> : <Steps {...view} select={closePanel} />}
    </div>
  )
}

const stepChoiceKey = (section, action) => JSON.stringify([section.key, action.id])

function SceneStepPicker({ sections, section, row, locate }) {
  // Keep the group identity in each option. Shared grouped menus are selection-only.
  const options = useMemo(() => sections.flatMap((item) =>
    item.rows.map((action) => ({
      value: stepChoiceKey(item, action),
      label: `${action.label} · ${item.title}`,
      actionLabel: action.label,
      keywords: [item.title, item.routeLabel, action.label, action.action, action.input, action.result, ...action.roles].filter(Boolean).join(' '),
      item,
      action,
    }))
  ), [sections])

  return (
    <AppSelect
      aria-label="定位步骤"
      className="erp-scene__step-picker"
      label="定位步骤"
      value={stepChoiceKey(section, row)}
      options={options}
      allowClear={false /* 不可清空：场景始终显示一个已选动作。 */}
      showSearch
      virtual={false}
      optionFilterProp="keywords"
      optionLabelProp="actionLabel"
      onSelect={(_value, option) => locate(option.item, option.action)}
    />
  )
}

export default function BusinessScenarioMap({
  title,
  chainOptionGroups,
  composition,
  selection,
  onSelect,
}) {
  const { scene, section, row, display, plan, run } = selection
  const connections = useMemo(() => sceneConnections(scene), [scene])
  const [selectedEdge, setSelectedEdge] = useState(null)
  const onSelectedEdgeChange = useCallback((key) => {
    setSelectedEdge(key ? { row, edge: connections.byId.get(key) } : null)
  }, [connections, row])
  const panel = SCENE_PANELS.find((item) => item.value === display)
  const panelFocus = useWorkbenchPanelFocus()
  const [stepping, setStepping] = useState(false)
  const handoff = scene.handoffs.get(row)
  const [opened, setOpened] = useState(null)
  const [failedRecheck, setFailedRecheck] = useState(false)
  const [purchaseReview, setPurchaseReview] = useState(false)
  const planReview = planReviewActions(section)
  const inlineHandoff = Boolean(planReview || (scene.key === PRODUCTION_SCENE && section.key === 'exception'))
  const declined = row === planReview?.declined

  const detailId = useId()
  const workspace = useRef(null)
  const drawing = useRef(null)
  const detail = useRef(null)
  const trigger = useRef(null)
  const toolbar = useRef(null)
  const [wide, setWide] = useState(null)
  const [laneSection, showLanes] = useState(null)
  const lanesVisible = inlineHandoff && laneSection === section
  const location = useLocation()
  const [override, setOverride] = useState(null)
  // 只带业务链的入口虽有默认动作，但没有要求打开详情。显式定位和浏览历史沿用对应动作。
  const params = new URLSearchParams(location.search)
  const located = params.has('stage') || params.has('at')
  const requested = override?.key === location.key ? override.open : located
  const showing = requested && !panel
  const narrowDetail = showing && wide === false
  const showHandoff = handoff && opened?.row === row
  // 关闭详情和浏览器退回主图都会结束试走，临时打开查阅面板则保留进度。
  useLayoutEffect(() => {
    if (!requested) setStepping(false)
  }, [requested])
  const openDetail = (source) => {
    if (!detail.current?.contains(source)) {
      trigger.current = source
      showLanes(null)
    }
    setOverride({ key: location.key, open: true })
  }
  const closeDetail = () => {
    setOverride({ key: location.key, open: false })
    const source = trigger.current
    window.requestAnimationFrame(() => {
      const fallback = drawing.current?.querySelector('.erp-scene__stage[aria-pressed="true"]')
      const target = source?.isConnected && source.getClientRects().length ? source : fallback
      target?.focus({ preventScroll: true })
    })
  }
  useLayoutEffect(() => {
    if (plan || !workspace.current) return undefined
    const header = toolbar.current
    const update = () => workspace.current?.style.setProperty('--scene-header-height', `${header.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    return () => observer.disconnect()
  }, [plan])
  useLayoutEffect(() => {
    if (!showing || plan || wide === null) return
    const pane = detail.current
    const active = pane.querySelector('.erp-scene__list [aria-pressed="true"]')
    if (narrowDetail && !pane.contains(document.activeElement)) {
      pane.focus({ preventScroll: true })
      if (toolbar.current.getBoundingClientRect().top < 0) toolbar.current.scrollIntoView({ block: 'start' })
    }
    if (lanesVisible || !active || !wide) return
    // 工具栏换行会改变详情可用高度。按最终盒模型定位当前步骤及结果，人工滚动后不再抢回位置。
    const reveal = () => {
      const top = pane.querySelector('.erp-scene__heading').getBoundingClientRect().bottom
      const selected = active.getBoundingClientRect()
      const result = (pane.querySelector('.erp-scene__outcome') || pane.querySelector('.erp-node-flow'))?.getBoundingClientRect()
      const { bottom } = pane.getBoundingClientRect()
      if (result && result.bottom - selected.top <= bottom - top) {
        if (selected.top < top) pane.scrollTop += selected.top - top
        else if (result.bottom > bottom) pane.scrollTop += result.bottom - bottom
      } else if (selected.top < top) pane.scrollTop += selected.top - top
      else revealChildInScrollContainer(pane, active)
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(pane)
    observer.observe(pane.querySelector('article'))
    const stop = () => observer.disconnect()
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    events.forEach((event) => pane.addEventListener(event, stop, { capture: true, passive: true }))
    return () => {
      stop()
      events.forEach((event) => pane.removeEventListener(event, stop, true))
    }
  }, [showing, row, wide, narrowDetail, plan, lanesVisible])
  useLayoutEffect(() => {
    if (plan || narrowDetail || showHandoff) return
    const active = drawing.current?.querySelector('.erp-scene__stage[aria-pressed="true"]')
    const canvas = active?.closest('.erp-scene__canvas')
    if (canvas) revealChildInScrollContainer(canvas, active, 'inline')
  }, [row, section, wide, showing, narrowDetail, showHandoff, plan])
  const position = section.rows.indexOf(row)
  const home = { scene: scene.key, display }
  const change = (item, target = item.rows[0]) => {
    setOverride(null)
    onSelect({ ...home, stage: item.key, at: target.id })
  }
  const disposition = section.disposition || scene.disposition
  const main = !section.branch
  const recovery = section.key === 'exception' && failedRecheck
  const retest = section.key === 'rework' && row.stepKey === 'wip_batch:requires:finished_quality'
  const optional = section.rows[position + 1]
  const customer = optional?.substepKey === 'customer'
  const reverse = optional?.stepKey === 'returned_material_stock:reverses:production_material_return'
  const proceed = () => {
    if (customer || reverse) {
      if (section.rows[position + 2]) change(section, section.rows[position + 2])
      else if (next) change(next)
      else setStepping(false)
    }
  }
  const next = section.branch?.next
    ? scene.sections.find((s) => s.key === section.branch.next)
    : main
      ? scene.routes[scene.routes.indexOf(section) + 1]
      : null
  const last = position + 1 === section.rows.length || row === planReview?.approved
  const entry = composition.get(row.nodeID || `step:${row.stepKey}`)
  const nodeID = entry?.node.id
  const handoffs = entry?.outgoing.filter((edge) => edge.matched || edge.kind === 'dependency') || []
  const select = (item, action) => {
    if (item !== section) setFailedRecheck(false)
    change(item, action)
  }
  const locate = (item, action = item === section ? row : item.rows[0]) => {
    if (document.fullscreenElement && drawing.current?.contains(document.fullscreenElement)) {
      document.exitFullscreen()
    }
    const source = document.activeElement
    if (!detail.current?.contains(source)) {
      trigger.current = source
      showLanes(null)
    }
    if (!located || item !== section || action !== row) {
      select(item, action)
    } else {
      openDetail(source)
    }
  }
  const closePanel = (item, action) => {
    panelFocus.close()
    if (item && item !== section) setFailedRecheck(false)
    const chosen = item || section
    const target = action || (item ? chosen.rows[0] : row)
    if (item) {
      showLanes(null)
    }
    onSelect({
      scene: scene.key,
      ...((item || located) && { stage: chosen.key, at: target.id }),
      display: 'route',
    }, { replace: true })
  }
  const view = {
    composition,
    detailId: showing ? detailId : undefined,
    scene,
    section,
    row,
    select,
  }
  const lookupButton = ({ value, label }) => (
    <ToolbarButton
      key={value}
      aria-haspopup="dialog"
      aria-expanded={display === value}
      onClick={(event) => {
        if (display === value) return closePanel()
        panelFocus.remember(event.currentTarget)
        onSelect({
          ...home,
          ...((requested || located) && { stage: section.key, at: row.id }),
          display: value,
        }, { replace: Boolean(panel) })
      }}
    >
      {label}
    </ToolbarButton>
  )
  const purchaseAction = purchaseScenes.includes(scene.key) && (
    <>
      <ToolbarButton onClick={() => setPurchaseReview(true)}>采购分支实测</ToolbarButton>
      <AppPanel title="采购入库与纠正" open={purchaseReview} onClose={() => setPurchaseReview(false)} width="min(1080px, 100vw)">
        {purchaseReview && <PurchaseFlowReceipt key={scene.key} chainKey={scene.key} />}
      </AppPanel>
    </>
  )
  const handoffButton = handoff && <ToolbarButton onClick={() => setOpened({ row })}>岗位交接</ToolbarButton>
  if (plan) {
    return (
      <WorkbenchSection flat className="erp-scene" aria-label="流程探索">
        <DevPageHeader title={<Typography.Title level={1}>{title}</Typography.Title>} navigation={<BusinessMapViewSwitch value="scene" />}>
          <DevReadingReturn />
        </DevPageHeader>
        <BusinessMapToolbar surface />
        <BusinessFlowProposal
          key={plan}
          scene={scene}
          plan={plan}
          run={run}
        />
      </WorkbenchSection>
    )
  }
  const sceneHeader = (
    <div className="erp-workbench-stack erp-scene__header" ref={toolbar}>
      <DevPageHeader
        navigation={(
          <BusinessMapViewSwitch
            value="scene"
            chain={scene.key}
            node={nodeID}
          />
        )}
        title={<Typography.Title level={1}>{title}</Typography.Title>}
      >
        <DevReadingReturn />
      </DevPageHeader>
      <WorkbenchSurface kind="operations" className="erp-scene__tools">
        <BusinessMapToolbar
          className="erp-flow-explorer__toolbar"
          aria-label="场景探索工具"
          role="group"
          tools={(
            <>
              <ToolbarButton
                onClick={() => {
                  if (!stepping) {
                    if (!showing) locate(section)
                    else showLanes(null)
                    setFailedRecheck(false)
                  }
                  setStepping(!stepping)
                }}
              >
                {stepping ? '退出试走' : '逐步试走'}
              </ToolbarButton>
              {SCENE_PANELS.map(lookupButton)}
              <FormulaRefBadge
                modelTopic="handoff"
                label="衔接公式"
                extraTopics={['split']}
                context={{
                  chain: scene.label,
                  pair: scenePair(composition, scene, section, row, !showHandoff && selectedEdge?.row === row ? selectedEdge.edge : null),
                }}
              />
            </>
          )}
        >
          <BusinessChainDesignPicker
            kind="chain"
            value={scene.key}
            groups={chainOptionGroups}
            onChange={(key) => {
              setStepping(false)
              setFailedRecheck(false)
              onSelect({ scene: key, display: 'route' })
            }}
          />
          <SceneStepPicker sections={view.scene.sections} section={section} row={row} locate={locate} />
        </BusinessMapToolbar>
      </WorkbenchSurface>
    </div>
  )
  return (
    <WorkbenchSection flat className="erp-scene" aria-label="流程探索">
      {sceneHeader}
      <WorkbenchSurface className="erp-scene__workspace">
        <SplitLayout
          ref={workspace}
          className="erp-scene__split"
          resizable
          resizeRight
          active={showing && wide === true}
          onCapacityChange={setWide}
          label="调整当前环节详情宽度"
          controls={detailId}
          storageKey="plush_dev_scene_detail_width"
          initialRatio={0.38}
          min={396}
          minOther={560}
          max={860}
          onKeyDown={(event) => {
            if (showing && event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement) {
              event.stopPropagation()
              closeDetail()
            }
          }}
        >
          <div ref={drawing} hidden={narrowDetail} className="erp-scene__primary">
            {showHandoff ? (
              <SceneHandoff key={row.id} handoff={handoff} onBack={() => setOpened(null)} />
            ) : (
              <Route
                {...view}
                connections={connections}
                onSelectedEdgeChange={onSelectedEdgeChange}
                handoffButton={handoffButton}
                select={locate}
              />
            )}
          </div>
          <div className="erp-scene__rail" hidden={!showing}>
            {requested && (
              <section id={detailId} ref={detail} tabIndex={-1} aria-label="当前环节" className="erp-scene__detail">
                <div className="erp-scene__heading">
                  <h2>{section.title}</h2>
                  <span>{section.routeLabel} · {position + 1} / {section.rows.length}</span>
                  {inlineHandoff && (
                    <SlidingSegmented
                      aria-label="当前环节查阅方式"
                      options={['办理步骤', '岗位泳道']}
                      value={lanesVisible ? '岗位泳道' : '办理步骤'}
                      onChange={(value) => {
                        detail.current.scrollTop = 0
                        showLanes(value === '岗位泳道' ? section : null)
                      }}
                    />
                  )}
                  <ToolbarButton aria-label="关闭环节详情" onClick={closeDetail}>
                    {wide ? '关闭详情' : '返回阶段图'}
                  </ToolbarButton>
                </div>
                <div hidden={lanesVisible}>
                  <div className="erp-scene__list" role="group" aria-label="本环节动作">
                    {section.rows.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        aria-label={action.label}
                        aria-pressed={action === row}
                        onClick={() => change(section, action)}
                      >
                        <span>{section.rows.indexOf(action) + 1}</span>
                        <strong>{action.label}</strong>
                        <small>{action.roles.join('、')}</small>
                      </button>
                    ))}
                  </div>
                  <article aria-live="polite">
                    <NodeFlow node={entry?.node} row={row} ports={scenePorts(composition, row)} role={row.roles.join('、')} />
                    {handoffs.length > 0 && (
                      <div className="erp-scene__connections" aria-label="关联条件与去向" role="group">
                        {handoffs.map((edge) => {
                          const target = composition.get(edge.to).node
                          const local = section.rows.find((action) => action.id === edge.to)
                          return (
                            <span key={edge.to} data-dependency={!edge.matched || undefined}>
                              {connectionCaption(edge)}
                              {edge.matched ? <ArrowRightOutlined aria-hidden="true" /> : <BranchesOutlined aria-label="关联条件" />}
                              {local?.label || target.label}
                            </span>
                          )
                        })}
                      </div>
                    )}
                    {scene.key === PRODUCTION_SCENE && ['receive', 'pack'].includes(section.key) && (
                      <>
                        <ProductionHandoffDiagram />
                        <p>成品收仓须核对来源手工批已接收，且没有未反转的异常。包装领用须绑定该批已过账的收仓单，按单扣减可用余额，不能跨单借用。</p>
                      </>
                    )}
                    {disposition && (
                      <div aria-label="生产异常去向" role="group">
                        <p>{disposition.dispatch}</p>
                        {disposition.exits.map((exit) => (
                          <p key={exit.stage}>
                            <strong>{exit.caption}</strong> · {exit.hint}
                            {section.key === exit.stage ? '（当前出口）' : (
                              <ToolbarButton onClick={() => {
                                setStepping(false)
                                setFailedRecheck(false)
                                onSelect({ scene: exit.scene, stage: exit.stage, display: 'route' })
                              }}
                              >查看{exit.caption}步骤
                              </ToolbarButton>
                            )}
                          </p>
                        ))}
                      </div>
                    )}
                    {row.condition && (
                      <p>
                        {row.exception ? '异常处理 ' : ''}
                        {row.condition}
                      </p>
                    )}
                    {section.branch && (!planReview || row === planReview.approved) && (
                      <div className="erp-scene__outcome">
                        <BranchesOutlined aria-hidden="true" />
                        <span>{section.hint} · {section.branch.outcome}</span>
                        {!stepping && next && <span>{section.disposition && '仅手工返工 · '}后续环节 · {next.title}</span>}
                      </div>
                    )}
                    {scene.key === PRODUCTION_SCENE && section.key === 'rework' && (
                      <ReworkExample section={section} row={row} select={select} />
                    )}
                  </article>
                  {stepping && (
                    <div className="erp-scene__footer">
                      <div>
                        <span>按条件试走，不写入 ERP</span>
                        {(customer || reverse) && (
                          <ToolbarButton onClick={() => change(section, optional)}>
                            {customer ? '需要客户验货' : '退仓有误，查看冲正'}
                          </ToolbarButton>
                        )}
                        {(row === planReview?.submit || row === planReview?.review) && (
                          <ToolbarButton onClick={() => change(section, planReview.declined)}>
                            {row === planReview.submit ? '申请人撤回' : '驳回'}
                          </ToolbarButton>
                        )}
                        {retest && (
                          <ToolbarButton
                            onClick={() => {
                              setFailedRecheck(true)
                              change(scene.sections.find((item) => item.key === 'exception'))
                            }}
                          >
                            复检不合格
                          </ToolbarButton>
                        )}
                        {recovery && <span>补制批未收仓，批准后另行执行，库存不再扣减</span>}
                        {scene.branches
                          .filter((item) => item.branch.at === section.key)
                          .map((item) => (
                            <ToolbarButton key={item.key} onClick={() => change(item)}>
                              {item.title}
                            </ToolbarButton>
                          ))}
                      </div>
                      <div>
                        <ToolbarButton
                          disabled={!position && (!main || section === scene.routes[0])}
                          onClick={() => {
                            if (declined) change(section, planReview.review)
                            else if (position) change(section, section.rows[position - 1])
                            else {
                              const previous = scene.routes[scene.routes.indexOf(section) - 1]
                              change(previous, previous.rows.at(-1))
                            }
                          }}
                        >
                          上一步
                        </ToolbarButton>
                        <ToolbarButton
                          type="primary"
                          onClick={() => {
                            if (declined) change(scene.routes.find((s) => s.key === 'make'))
                            else if (customer || reverse) proceed()
                            else if (!last) change(section, section.rows[position + 1])
                            else if (recovery) {
                              const rework = scene.sections.find((item) => item.key === 'rework')
                              setFailedRecheck(false)
                              change(
                                rework,
                                rework.rows.find((action) => action.stageKey === 'handwork_execute')
                              )
                            } else if (next) change(next)
                            else setStepping(false)
                          }}
                        >
                          {declined ? '原计划继续' : row === planReview?.submit ? '交生产经理审批' : row === planReview?.review ? '批准后复查齐套' : customer
                            ? '无需客户验货，继续'
                            : reverse
                              ? '退仓无误，结束'
                              : retest
                                ? '复检通过'
                                : !last
                                  ? '下一步'
                                  : recovery
                                    ? '转到新批补制'
                                    : next
                                      ? `${section.disposition ? '手工返工，' : ''}转到${next.title}`
                                      : '结束试走'}
                        </ToolbarButton>
                      </div>
                    </div>
                  )}
                  {purchaseAction && <div className="erp-model-row">{purchaseAction}</div>}
                </div>
                {inlineHandoff && (
                  <div hidden={!lanesVisible}>
                    <BusinessSceneLanes {...view} group={sceneRoleLanes(section, row)} />
                  </div>
                )}
              </section>
            )}
          </div>
        </SplitLayout>
      </WorkbenchSurface>
      <AppPanel
        title={panel?.label}
        styles={{ body: { paddingBlockStart: 0 } }}
        open={Boolean(panel)}
        onClose={() => closePanel()}
        afterOpenChange={panelFocus.afterOpenChange}
        width="min(1100px, 96vw)"
        destroyOnHidden
      >
        {panel && (
          <SceneLookup view={view} display={display} closePanel={closePanel} />
        )}
      </AppPanel>
    </WorkbenchSection>
  )
}
