import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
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
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import WorkbenchObject from '../WorkbenchObject.jsx'
import { ConnectionPath } from '@/common/components/diagram/DiagramConnections.jsx'
import { CONNECTIONS, connectionStyle } from '@/common/components/diagram/diagramConnections.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import DevPageHeader from '../DevPageHeader.jsx'
import { DevReadingReturn } from '../DevReadingNavigation.jsx'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { PRODUCTION_SCENE, SCENE_MODES, planReviewActions, sceneRoleLanes } from '../../config/devBusinessScenes.mjs'
import BusinessScenarioMapCanvas from './BusinessScenarioMapCanvas.jsx'
import BusinessSceneLanes from './BusinessSceneLanes.jsx'
import { FlowLink, NodeFlow } from './BusinessNodeFlow.jsx'
import { ProductionHandoffDiagram } from './BusinessConnectionRules.jsx'
import { connectionCaption, scenePorts } from '../../config/devBusinessComposition.mjs'
import { isModelAction } from '../../config/devBusinessModeling.mjs'
import SceneVerification from './SceneVerification.jsx'
import ProductionCycleCase from './ProductionCycleCase.jsx'
import { devFlowExplorerChainURL, devFlowExplorerLibraryURL, devFlowModelURL } from '../../config/devRoutes.mjs'
import FlowCheckLink from './FlowCheckLink.jsx'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessMapViewSwitch from './BusinessMapViewSwitch.jsx'
import BusinessFlowProposal, { ReadingHelp } from './BusinessFlowProposal.jsx'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import PurchaseFlowReceipt, { purchaseScenes } from './PurchaseFlowReceipt.jsx'
import FlowQuantitySteps from './FlowQuantitySteps.jsx'
import { productionReadbackLabel } from './productionMaterialReadback.mjs'
import { layoutScenarioRoute, scenarioWireLabel, SCENE_ROUTE_ARROW_SIZE } from './businessScenarioMapLayout.mjs'
import './businessScenarioMap.css'

const objectModes = SCENE_MODES.map((mode) => mode.value === 'route' ? { ...mode, label: '按业务对象' } : mode)
const checkModes = SCENE_MODES.map((mode) => mode.value === 'route' ? { ...mode, label: '按校验情形' } : mode)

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
      <strong><Icon className="erp-scene__stage-icon" aria-hidden="true" />{item.title}</strong>
      <span className="erp-scene__hint">{item.hint}</span>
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
            <g key={key} data-kind={branch.next ? 'resume' : 'branch'} data-graph-edge={edge.key} style={{ color: connectionStyle(edge.kind).color }}>
              {leader && <line className="erp-scene__label-leader" x1={leader[0][0]} y1={leader[0][1]} x2={leader[1][0]} y2={leader[1][1]} />}
              <g transform={position && `translate(${position.translate.join(' ')})`} visibility={position ? undefined : 'hidden'}>
                {position && <rect {...position.frame} rx="6" />}
                <text data-scene-label={key}>{scenarioWireLabel(item)}</text>
              </g>
            </g>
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

function sceneConnections(scene) {
  const nodes = scene.sections.map(({ key, title }) => ({ key, label: title }))
  const titles = new Map(nodes.map((node) => [node.key, node.label]))
  const edges = []
  const add = (from, to, kind, label, description) => edges.push({
    key: `${from}:${to}`,
    from,
    to,
    kind,
    label,
    description,
    accessibleLabel: `${CONNECTIONS[kind].name}：${titles.get(from)} 到 ${titles.get(to)}`,
  })
  scene.routes.slice(1).forEach((item, i) => add(scene.routes[i].key, item.key, 'main', item.hint))
  for (const { key, branch, hint } of scene.branches) {
    add(branch.at, key, branch.exception ? 'exception' : 'condition', hint, branch.outcome)
    if (branch.next) add(key, branch.next, branch.handoff ? 'handoff' : 'return', branch.outcome)
  }
  return { scope: scene.key, nodes, edges, byId: new Map(edges.map((edge) => [edge.key, edge])) }
}

function Route({ scene, section, select, row, detailId, summary }) {
  const production = scene.key === PRODUCTION_SCENE && !section.check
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
    <DiagramViewer renderer={BusinessScenarioMapCanvas} connectionLegend={connections} summary={summary} selection={section}>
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

function Steps({ scene, section, row, select, composition, detailId, onOpenVerification }) {
  return (
    <TableScrollRegion className="erp-scene__scroll" role="region" tabIndex={0} aria-label="场景步骤明细">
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
              const [input, output] = scenePorts(composition, action, section.check)
              const active = item === section && row === action
              return (
                <tr key={item.key + action.id} data-active={active}>
                  <td>{item.branch && <BranchesOutlined aria-label="条件分支" />} {item.title} · {index + 1}</td>
                  <td>{input}{active && action.condition && <small>{action.condition}</small>}</td>
                  <th scope="row">
                    <button type="button" className="erp-scene__pick" aria-pressed={active} aria-controls={detailId} onClick={() => select(item, action)}>
                      {action.label}
                      <small><UserOutlined /> {action.roles.join('、')}</small>
                    </button>
                  </th>
                  <td>{action.required && '需核对 · '}{output}</td>
                  <td>
                    {action.stageKey ? '履约工序' : '标准节点'} · {action.action}
                    <div><SceneVerification row={action} from={scene.label} onOpenVerification={onOpenVerification} /></div>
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

function revealSceneSelection(detail, bar, kind) {
  const area = detail?.previousElementSibling
  if (!area) return
  const action = area.querySelector('.erp-scene__pick[aria-pressed="true"]')
  const active = action || area.querySelector('.erp-scene__stage[aria-pressed="true"]')
  if (active) revealChildInScrollContainer(area, active, 'inline')
  if (!kind && !area.matches('.erp-lanes')) return
  // The production map selects a stage. Its individual actions live in the detail list.
  const target = (!kind && area.matches('.erp-lanes')) || (kind === 'action' && !action)
    ? detail.querySelector('.erp-scene__list [aria-pressed="true"]')
    : active
  if (!target) return
  const { top, bottom } = target.getBoundingClientRect()
  const clearance = bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight + 12 : 12
  // 仅滚动被遮挡的距离，保留步骤选择器与邻近节点。
  const delta = top < clearance ? top - clearance : Math.max(0, bottom - window.innerHeight + 8)
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' })
}

export default function BusinessScenarioMap({
  title,
  chainOptionGroups,
  composition,
  selection,
  onSelect,
  onOpenVerification,
  onOpenMaterialReadback,
}) {
  const { scene, section, row, display, plan, run } = selection
  const showSteps = display === 'model'
  const laneGroup = display === 'roles' ? sceneRoleLanes(section, row) : null
  const [stepping, setStepping] = useState(false)
  const [failedRecheck, setFailedRecheck] = useState(false)
  const [cycleOpen, setCycleOpen] = useState(false)
  const [purchaseReview, setPurchaseReview] = useState(false)
  const planReview = planReviewActions(section)
  const declined = row === planReview?.declined

  const detailId = useId()
  const actionsId = useId()
  const detail = useRef(null)
  const toolbar = useRef(null)
  const pendingReveal = useRef(null)
  useLayoutEffect(() => {
    revealSceneSelection(detail.current, toolbar.current, pendingReveal.current)
    pendingReveal.current = null
  }, [display, row, section])
  const position = section.rows.indexOf(row)
  const home = { scene: scene.key, stage: section.key, at: row.id, display }
  const change = (item, target = item.rows[0]) => onSelect({ ...home, stage: item.key, at: target.id })
  const main = scene.key === PRODUCTION_SCENE && !section.branch && !section.check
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
  const destination = row.href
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
      revealSceneSelection(detail.current, toolbar.current, 'action')
      return
    }
    pendingReveal.current = 'action'
    select(item, action)
  }
  const view = {
    composition,
    detailId,
    scene: section.check
      ? {
          ...scene,
          sections: scene.checks,
          routes: scene.checks,
          branches: [],
          roles: [...new Set(scene.checks.flatMap((check) => check.rows.flatMap((r) => r.roles)))],
        }
      : scene,
    section,
    row,
    select,
  }
  const cycleAction = scene.key === PRODUCTION_SCENE && (
    <Button aria-haspopup="dialog" onClick={() => setCycleOpen(true)}>100 只熊 · 整单案例</Button>
  )
  const purchaseAction = purchaseScenes.includes(scene.key) && (
    <>
      <Button onClick={() => setPurchaseReview(true)}>采购分支实测</Button>
      <AppDrawer title="采购入库与纠正" open={purchaseReview} onClose={() => setPurchaseReview(false)} width="min(1080px, 100vw)">
        {purchaseReview && <PurchaseFlowReceipt key={scene.key} chainKey={scene.key} onOpenVerification={onOpenVerification} />}
      </AppDrawer>
    </>
  )
  const summary = (
    <div className="erp-scene__summary">
      <h2>
        {scene.key === PRODUCTION_SCENE ? '生产流程' : section.check ? '校验办理结果' : '业务对象'}
      </h2>
      {scene.key === PRODUCTION_SCENE && <span>主线 {scene.routes.length} 个环节 · {scene.branches.length} 个分支</span>}
    </div>
  )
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
          onOpenVerification={onOpenVerification}
        />
      </WorkbenchSection>
    )
  }
  return (
    <WorkbenchSection flat className="erp-scene" aria-label="流程探索">
      <DevPageHeader
        navigation={<BusinessMapViewSwitch value="scene" />}
        title={<Typography.Title level={1}>{title}</Typography.Title>}
      >
        <DevReadingReturn />
      </DevPageHeader>
      <WorkbenchSurface kind="operations" className="erp-scene__tools" data-step-tools={showSteps || undefined} ref={toolbar}>
        <WorkbenchToolbar
          className="erp-flow-explorer__toolbar"
          aria-label="场景探索工具"
          role="group"
          tools={(
            <>
              <FlowLink from={scene.label} to={devFlowExplorerChainURL(scene.key)}>查看完整链路图</FlowLink>
              {cycleAction}
              {!showSteps && <>{purchaseAction}<ReadingHelp /></>}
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
              if (showSteps) pendingReveal.current = 'view'
              onSelect({ scene: key, display })
            }}
          />
          {scene.key !== PRODUCTION_SCENE && (
            <AppSelect
              aria-label="查看业务或校验情形"
              label="查看内容"
              value={section.check ? section.key : 'business'}
              options={[
                { label: '业务动作', value: 'business' },
                ...scene.checks.map((check) => ({ label: `校验 · ${check.title}`, value: check.key })),
              ]}
              onChange={(key) => {
                setStepping(false)
                if (showSteps) pendingReveal.current = 'view'
                change(scene.checks.find((item) => item.key === key) || scene.sections[0])
              }}
            />
          )}
          <SlidingSegmented
            aria-label="场景展示方式"
            value={display}
            options={section.check ? checkModes : scene.key === PRODUCTION_SCENE ? SCENE_MODES : objectModes}
            onChange={(value) => {
              pendingReveal.current = 'view'
              onSelect({ ...home, display: value })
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
              <FlowCheckLink chainKey={row.chainKey} reference={[section.title, row.label].join(' / ')} />
              {nodeID && (
                <FlowLink from={scene.label} to={devFlowExplorerLibraryURL({ node: nodeID })}>节点与连线</FlowLink>
              )}
              {!section.check && isModelAction(composition.get(nodeID)?.node) && (
                <FlowLink from={scene.label} to={devFlowModelURL(scene.key, nodeID)}>带入组合</FlowLink>
              )}
              {destination && <FlowLink from={scene.label} to={destination}>查看履约工序</FlowLink>}
              {onOpenMaterialReadback && readbackLabel && (
                <Button type="link" aria-haspopup="dialog" onClick={onOpenMaterialReadback}>{readbackLabel}</Button>
              )}
              <SceneVerification row={row} from={scene.label} onOpenVerification={onOpenVerification} />
              <div className="erp-scene__footer">
                {stepping && (
                  <div>
                    <span>按条件试走，不写入 ERP</span>
                    {(customer || reverse) && (
                      <Button onClick={() => change(section, optional)}>
                        {customer ? '需要客户验货' : '退仓有误，查看冲正'}
                      </Button>
                    )}
                    {(row === planReview?.submit || row === planReview?.review) && (
                      <Button onClick={() => change(section, planReview.declined)}>
                        {row === planReview.submit ? '申请人撤回' : '驳回'}
                      </Button>
                    )}
                    {retest && (
                      <Button
                        onClick={() => {
                          setFailedRecheck(true)
                          change(scene.sections.find((item) => item.key === 'exception'))
                        }}
                      >
                        复检不合格
                      </Button>
                    )}
                    {recovery && <span>补制批未收仓，批准后另行执行，库存不再扣减</span>}
                    {scene.branches
                      .filter((item) => item.branch.at === section.key)
                      .map((item) => (
                        <Button key={item.key} onClick={() => change(item)}>
                          {item.title}
                        </Button>
                      ))}
                    <Button type="text" onClick={() => setStepping(false)}>
                      退出试走
                    </Button>
                  </div>
                )}
                <div>
                  <Button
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
                  </Button>
                  {!stepping ? (
                    <Button
                      type="primary"
                      onClick={() => {
                        setStepping(true)
                        setFailedRecheck(false)
                      }}
                    >
                      逐步试走
                    </Button>
                  ) : (
                    <Button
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
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        />
      </WorkbenchSurface>
      {scene.key === PRODUCTION_SCENE && (
        <AppDrawer title="100 只熊 · 整单案例" open={cycleOpen} onClose={() => setCycleOpen(false)} width="min(1050px, 100vw)" destroyOnHidden>
          {cycleOpen && (
            <ProductionCycleCase
              scene={scene}
              onOpenVerification={onOpenVerification}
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
        </AppDrawer>
      )}
      {!showSteps && (scene.key !== PRODUCTION_SCENE || display !== 'route') && summary}
      {showSteps && (
        <details className="erp-scene__step-notes">
          <summary>场景说明与辅助操作</summary>
          {summary}
          <div className="erp-scene__note-actions">
            {purchaseAction}
            <ReadingHelp />
          </div>
        </details>
      )}
      {display === 'route' ? (
        <Route {...view} summary={summary} />
      ) : display === 'roles' ? (
        <BusinessSceneLanes {...view} group={laneGroup} />
      ) : (
        <Steps {...view} onOpenVerification={onOpenVerification} />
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
            {(laneGroup?.visible || section.rows).map((action) => (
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
          <NodeFlow node={entry?.node} row={row} ports={scenePorts(composition, row, section.check)} role={row.roles.join('、')} />
          {!section.check && handoffs.length > 0 && (
            <div className="erp-scene__connections" aria-label="关联条件与去向" role="group">
              {handoffs.map((edge) => {
                const target = composition.get(edge.to).node
                const local = section.rows.find((action) => action.id === edge.to)
                return (
                  <span key={edge.to} data-dependency={!edge.matched || undefined}>
                    {connectionCaption(edge)}
                    {edge.matched ? <ArrowRightOutlined aria-hidden="true" /> : <BranchesOutlined aria-label="关联条件" />}
                    {local ? (
                      <Button type="link" size="small" onClick={() => change(section, local)}>{local.label}</Button>
                    ) : (
                      <FlowLink from={scene.label} to={devFlowExplorerLibraryURL({ node: target.id })}>{target.label}</FlowLink>
                    )}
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
              {!stepping && next && (
                <Button type="link" onClick={() => change(next)}>查看{next.title}</Button>
              )}
            </div>
          )}
          {scene.key === PRODUCTION_SCENE && section.key === 'rework' && (
            <ReworkExample section={section} row={row} select={select} />
          )}
        </article>
      </SplitLayout>
    </WorkbenchSection>
  )
}
