import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Typography } from 'antd'
import {
  ArrowRightOutlined,
  BranchesOutlined,
  CheckSquareOutlined,
  ContainerOutlined,
  DeploymentUnitOutlined,
  FileTextOutlined,
  InboxOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SwapOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import WorkbenchObject from '../WorkbenchObject.jsx'
import { ConnectionPath, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { bpmnPathTypes } from '../../config/devBpmn.mjs'
import { bpmnSymbolTypes } from './BpmnLegend.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import DevPageHeader from '../DevPageHeader.jsx'
import { DevReadingReturn, DevReferenceLink } from '../DevReadingNavigation.jsx'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import { PRODUCTION_SCENE, SCENE_PANELS, fulfillmentTarget, planReviewActions, sceneRoleLanes } from '../../config/devBusinessScenes.mjs'
import BusinessScenarioMapCanvas from './BusinessScenarioMapCanvas.jsx'
import BusinessSceneLanes, { RoleMatrix } from './BusinessSceneLanes.jsx'
import { NodeFlow } from './BusinessNodeFlow.jsx'
import { ProductionHandoffDiagram } from './BusinessConnectionRules.jsx'
import { connectionCaption, scenePorts } from '../../config/devBusinessComposition.mjs'
import ProductionCycleCase from './ProductionCycleCase.jsx'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessMapViewSwitch from './BusinessMapViewSwitch.jsx'
import BusinessFlowProposal, { ReadingHelp } from './BusinessFlowProposal.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import PurchaseFlowReceipt, { purchaseScenes } from './PurchaseFlowReceipt.jsx'
import FlowQuantitySteps from './FlowQuantitySteps.jsx'
import { productionReadbackLabel } from './productionMaterialReadback.mjs'
import { layoutScenarioRoute, scenarioWireLabel, SCENE_ROUTE_ARROW_SIZE } from './businessScenarioMapLayout.mjs'
import './businessScenarioMap.css'

const icons = {
  release: FileTextOutlined,
  prepare: DeploymentUnitOutlined,
  make: SettingOutlined,
  hand: ToolOutlined,
  receive: InboxOutlined,
  pack: ContainerOutlined,
  short: ReloadOutlined,
  change: SwapOutlined,
  replan: SafetyCertificateOutlined,
  return: InboxOutlined,
  rework: ToolOutlined,
  exception: SafetyCertificateOutlined,
}

// The example links to the same registered actions as the map. Its quantities never enter instance tracking.
const reworkExample = [
  ['step:finished_goods_lot:creates_fact_draft:production_rework', '登记返工', '100 只'],
  ['step:production_rework:calls_domain_command:verified_production_rework', '仓库实点', '100 只'],
  ['step:verified_production_rework:reworks:wip_batch', '确认扣回', '97 只'],
  ['action:wip_batch:posts_fact:production_completion:post', '补制入库', '100 只'],
]

function ReworkExample({ section, row, select }) {
  return (
    <FlowQuantitySteps
      heading="返工库存示例"
      note="100 只熊中有 3 只返工"
      activeId={row.id}
      items={reworkExample.map(([id, label, value]) => ({
        id, label, value, target: section.rows.find((action) => action.id === id),
      }))}
      onSelect={(action) => select(section, action)}
    />
  )
}

function Stage({ item, section, select, detailId, parent, column, destination }) {
  const Icon = icons[item.key] || CheckSquareOutlined
  const { branch } = item
  const description = React.useId()
  return (
    <button
      type="button"
      className="erp-scene__stage"
      data-stage={item.key}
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
      <strong>{!column && <Icon className="erp-scene__stage-icon" aria-hidden="true" />}{item.title}</strong>
      <span className="erp-scene__hint">{item.hint}</span>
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
      // Exclude the overflow captions below the card rows from the drawing area.
      const lastCardBottom = Math.max(...Object.values(boxes).map(({ bottom }) => bottom))
      const height = lastCardBottom + parseFloat(getComputedStyle(graph).paddingBottom)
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
      <svg ref={svg} className="erp-scene__wires" aria-label="生产流程连线">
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
  main: bpmnPathTypes.main,
  otherwise: { ...bpmnPathTypes.main, name: '默认路径', flowOrigin: 'default' },
  branch: { ...bpmnPathTypes.branch, flowOrigin: 'conditional' },
  exception: { ...bpmnPathTypes.exception, flowOrigin: 'conditional' },
  recovery: bpmnPathTypes.recovery,
  handoff: { ...bpmnPathTypes.passed, name: '移交包装' },
}

function sceneConnections(scene) {
  const nodes = scene.sections.map(({ key, title }) => ({ key, label: title, symbol: 'subprocess' }))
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
    add(branch.at, key, branch.exception ? 'exception' : 'branch', hint, branch.outcome)
    if (branch.next) add(key, branch.next, branch.handoff ? 'handoff' : 'recovery', branch.outcome)
  }
  return {
    scope: scene.key,
    nodes,
    edges,
    notation: 'bpmn',
    pathTypes: scenePaths,
    symbolTypes: bpmnSymbolTypes,
    byId: new Map(edges.map((edge) => [edge.key, edge])),
  }
}

function SceneHandoff({ handoff, rowId, onBack, initial }) {
  const { flow, stage, key, label } = handoff
  const [selected, select] = useState(flow.nodes.some((item) => item.key === initial) ? initial : key)
  const node = flow.nodes.find((item) => item.key === selected)
  return (
    <WorkbenchSurface className="erp-workbench-stack" aria-label="场景岗位交接">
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
        actions={(
          <DevReferenceLink
            buttonType="default"
            to={fulfillmentTarget(stage, selected)}
            captureSourceContext={() => ({ sceneHandoff: { rowId, stage, selected } })}
          >
            查看履约依据
          </DevReferenceLink>
        )}
      >
        <span aria-live="polite">{node.details[0]?.text}</span>
      </WorkbenchToolbar>
    </WorkbenchSurface>
  )
}

function Route({ scene, section, select, row, detailId, handoffButton }) {
  const production = scene.key === PRODUCTION_SCENE
  const connections = useMemo(() => production ? sceneConnections(scene) : null, [production, scene])
  const controls = { section, select, detailId }
  if (!production) {
    return (
      <div className="erp-scene__canvas erp-scene__objects" role="group" aria-label="核对场景">
        {scene.sections.map((item) => (
          <section key={item.key} className="erp-scene__object" data-current={item === section || undefined}>
            <Stage item={item} {...controls} />
            {item.rows.map((action) => (
              <button
                key={action.id}
                type="button"
                className="erp-scene__pick"
                aria-pressed={row === action}
                aria-controls={detailId}
                onClick={() => select(item, action)}
              >
                <strong>{action.label}</strong>
                <ArrowRightOutlined aria-hidden="true" />
                <span>{action.required && '需核对 · '}{action.result}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
    )
  }
  return (
    <DiagramViewer
      renderer={BusinessScenarioMapCanvas}
      notation="bpmn"
      connectionLegend={connections}
      heading={{ title: '生产场景总览', counts: `主线 ${scene.routes.length} 个环节 · ${scene.branches.length} 个分支` }}
      handoffButton={handoffButton}
      selection={section}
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
      <table data-table-lines="appearance" className="erp-scene__grid erp-scene__model">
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
                  <td>{item.branch && <BranchesOutlined aria-label="条件分支" />} {item.title} · {index + 1}</td>
                  <td>{input}{active && action.condition && <small>{action.condition}</small>}</td>
                  <th scope="row">
                    {action.label}
                    <small><UserOutlined /> {action.roles.join('、')}</small>
                  </th>
                  <td>{action.required && '需核对 · '}{output}</td>
                  <td>
                    {action.nodeID ? '标准节点' : '履约工序'} · {action.action}
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </TableScrollRegion>
  )
}

function SceneLookup({ view, display, inlineHandoff, closePanel }) {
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
      {display === 'roles' && !inlineHandoff && <BusinessSceneLanes {...view} group={sceneRoleLanes(section, row)} />}
      <div className="erp-scene__heading">
        <h3>{display === 'roles' ? '全链岗位分工' : view.scene.label}</h3>
        <div data-table-scroll-toolbar />
      </div>
      {display === 'roles' ? <RoleMatrix {...view} select={closePanel} /> : <Steps {...view} select={closePanel} />}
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
      keywords: [item.title, action.label, action.action, action.input, action.result, ...action.roles].filter(Boolean).join(' '),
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

function revealSceneSelection(detail, bar, locate) {
  const area = detail?.previousElementSibling
  if (!area) return
  const action = area.querySelector('.erp-scene__pick[aria-pressed="true"]')
  const active = action || area.querySelector('.erp-scene__stage[aria-pressed="true"]')
  if (active) revealChildInScrollContainer(area, active, 'inline')
  if (!locate) return
  const target = action || detail.querySelector('.erp-scene__list [aria-pressed="true"]')
  if (!target) return
  const clearance = bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight + 12 : 12
  // 空间足够时把审批交接和动作一起带入视口，窄窗优先定位选中动作。
  const handoff = detail.parentElement.querySelector(':scope > .erp-lanes')
  const available = window.innerHeight - clearance - 8
  const fits = (first, last) => last && last.getBoundingClientRect().bottom - first.getBoundingClientRect().top <= available
  const whole = fits(detail, handoff)
  const drawing = handoff?.querySelector('.erp-task-pool')
  const { top } = (whole ? detail : target).getBoundingClientRect()
  const { bottom } = (whole ? handoff : fits(target, drawing) ? drawing : target).getBoundingClientRect()
  const delta = top < clearance ? top - clearance : Math.max(0, bottom - window.innerHeight + 8)
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' })
}

export default function BusinessScenarioMap({
  title,
  chainOptionGroups,
  composition,
  selection,
  onSelect,
  onOpenMaterialReadback,
}) {
  const { scene, section, row, display, plan, run } = selection
  const panel = SCENE_PANELS.find((item) => item.value === display)
  const panelFocus = useWorkbenchPanelFocus()
  const [stepping, setStepping] = useState(false)
  const handoff = scene.handoffs.get(row)
  const saved = useLocation().state?.flowRestoreFrame?.sourceContext?.sceneHandoff
  const [opened, setOpened] = useState(() => saved && saved.rowId === row.id && saved.stage === handoff?.stage
    ? { row, selected: saved.selected } : null)
  const [failedRecheck, setFailedRecheck] = useState(false)
  const [cycleOpen, setCycleOpen] = useState(false)
  const [purchaseReview, setPurchaseReview] = useState(false)
  const planReview = planReviewActions(section)
  const inlineHandoff = Boolean(planReview || (scene.key === PRODUCTION_SCENE && section.key === 'exception'))
  const declined = row === planReview?.declined

  const detailId = useId()
  const actionsId = useId()
  const detail = useRef(null)
  const toolbar = useRef(null)
  const pendingReveal = useRef(false)
  useLayoutEffect(() => {
    const locate = pendingReveal.current || (inlineHandoff && !panel)
    pendingReveal.current = false
    const reveal = () => revealSceneSelection(detail.current, toolbar.current, locate)
    reveal()
    // 泳道在画布首次测量后适配宽度，按最终尺寸再定位一次。
    if (!inlineHandoff || !locate) return undefined
    const frame = requestAnimationFrame(reveal)
    return () => cancelAnimationFrame(frame)
  }, [display, row, section, inlineHandoff, panel])
  const position = section.rows.indexOf(row)
  const home = { scene: scene.key, stage: section.key, at: row.id, display }
  const change = (item, target = item.rows[0]) => onSelect({ ...home, stage: item.key, at: target.id })
  const main = scene.key === PRODUCTION_SCENE && !section.branch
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
  const readbackLabel = scene.key === PRODUCTION_SCENE && section.key === 'short'
    ? '核对齐套与采购入库'
    : productionReadbackLabel(row.stepKey)
  const entry = composition.get(row.nodeID || `step:${row.stepKey}`)
  const nodeID = entry?.node.representedBy || entry?.node.id
  const handoffs = entry?.outgoing.filter((edge) => edge.matched || edge.kind === 'dependency') || []
  const select = (item, action) => {
    if (item !== section) setFailedRecheck(false)
    change(item, action)
  }
  const locate = (item, action) => {
    if (item === section && action === row) {
      revealSceneSelection(detail.current, toolbar.current, true)
      return
    }
    pendingReveal.current = true
    select(item, action)
  }
  const closePanel = (item = section, action = row) => {
    panelFocus.close()
    if (item !== section) setFailedRecheck(false)
    pendingReveal.current = item !== section || action !== row
    onSelect({ scene: scene.key, stage: item.key, at: action.id, display: 'route' }, { replace: true })
  }
  const view = {
    composition,
    detailId,
    scene,
    section,
    row,
    select,
  }
  const cycleAction = scene.key === PRODUCTION_SCENE && (
    <ToolbarButton aria-haspopup="dialog" onClick={() => setCycleOpen(true)}>100 只熊 · 整单案例</ToolbarButton>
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
            fulfillment={handoff ? fulfillmentTarget(handoff.stage, handoff.key) : row.href}
          />
        )}
        title={<Typography.Title level={1}>{title}</Typography.Title>}
      >
        <DevReadingReturn />
      </DevPageHeader>
      <WorkbenchSurface kind="operations" className="erp-scene__tools">
        <WorkbenchToolbar
          className="erp-flow-explorer__toolbar"
          aria-label="场景探索工具"
          role="group"
          tools={(
            <>
              {SCENE_PANELS.map(({ value, label }) => (
                <ToolbarButton
                  key={value}
                  aria-haspopup="dialog"
                  aria-expanded={display === value}
                  onClick={(event) => {
                    if (display === value) return closePanel()
                    panelFocus.remember(event.currentTarget)
                    onSelect({ ...home, display: value }, { replace: Boolean(panel) })
                  }}
                >
                  {label}
                </ToolbarButton>
              ))}
              {cycleAction}
              {purchaseAction}
              <ReadingHelp />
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
        </WorkbenchToolbar>
        <WorkbenchObject
          embedded
          label={row.label}
          summary={<span>{row.source}{row.action !== row.label && ` · ${row.action}`}</span>}
          actions={(
            <>
              {onOpenMaterialReadback && readbackLabel && (
                <ToolbarButton aria-haspopup="dialog" onClick={onOpenMaterialReadback}>{readbackLabel}</ToolbarButton>
              )}
              <div className="erp-scene__footer">
                {stepping && (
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
                    <ToolbarButton onClick={() => setStepping(false)}>
                      退出试走
                    </ToolbarButton>
                  </div>
                )}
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
                  {!stepping ? (
                    <ToolbarButton
                      type="primary"
                      onClick={() => {
                        setStepping(true)
                        setFailedRecheck(false)
                      }}
                    >
                      逐步试走
                    </ToolbarButton>
                  ) : (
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
                                  ? `转到${next.title}`
                                  : '结束试走'}
                    </ToolbarButton>
                  )}
                </div>
              </div>
            </>
          )}
        />
      </WorkbenchSurface>
    </div>
  )
  return (
    <WorkbenchSection flat className="erp-scene" aria-label="流程探索">
      {sceneHeader}
      {scene.key === PRODUCTION_SCENE && (
        <AppPanel title="100 只熊 · 整单案例" open={cycleOpen} onClose={() => setCycleOpen(false)} width="min(1050px, 100vw)" destroyOnHidden>
          {cycleOpen && (
            <ProductionCycleCase
              scene={scene}
              onLocate={(item, action) => {
                setCycleOpen(false)
                locate(item, action)
              }}
              onRead={({ plan, run }) => {
                setCycleOpen(false)
                onSelect({ ...home, plan, run })
              }}
            />
          )}
        </AppPanel>
      )}
      {handoff && opened?.row === row ? (
        <SceneHandoff key={row.id} handoff={handoff} rowId={row.id} initial={opened.selected} onBack={() => setOpened(null)} />
      ) : (
        <>
          {scene.key !== PRODUCTION_SCENE && <div className="erp-scene__summary"><h2>业务对象</h2>{handoffButton}</div>}
          <Route {...view} handoffButton={handoffButton} />
        </>
      )}
      <SplitLayout
        as="section"
        id={detailId}
        className="erp-scene__detail"
        ref={detail}
        tabIndex={-1}
        aria-label="当前环节"
        resizable
        label="调整环节步骤列表宽度"
        controls={actionsId}
        storageKey="plush_dev_scene_actions_width"
        initial={(width) => width * 0.3}
        min={260}
        minOther={420}
        stackAt={700}
      >
        <div id={actionsId}>
          <div className="erp-scene__heading">
            <h2>{section.title}</h2>
            <span>
              {position + 1} / {section.rows.length}
            </span>
          </div>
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
            <ProductionHandoffDiagram />
          )}
          {row.condition && (
            <p>
              {row.exception ? '异常处理　' : ''}
              {row.condition}
            </p>
          )}
          {section.branch && (!planReview || row === planReview.approved) && (
            <div className="erp-scene__outcome">
              <BranchesOutlined aria-hidden="true" />
              <span>{section.hint} · {section.branch.outcome}</span>
              {!stepping && next && <span>后续环节 · {next.title}</span>}
            </div>
          )}
          {scene.key === PRODUCTION_SCENE && section.key === 'rework' && (
            <ReworkExample section={section} row={row} select={select} />
          )}
        </article>
      </SplitLayout>
      {inlineHandoff && <BusinessSceneLanes {...view} group={sceneRoleLanes(section, row)} />}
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
          <SceneLookup view={view} display={display} inlineHandoff={inlineHandoff} closePanel={closePanel} />
        )}
      </AppPanel>
    </WorkbenchSection>
  )
}
