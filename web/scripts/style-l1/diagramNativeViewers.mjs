import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import SplitLayout from '../../src/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '../../src/common/components/diagram/DiagramViewer.jsx'
import DevRelationshipCanvas from '../../src/dev-workbench/components/DevRelationshipCanvas.jsx'
import BusinessChainDesignCanvas from '../../src/dev-workbench/components/flow-state/BusinessChainDesignCanvas.jsx'
import { createBusinessChainViewport } from '../../src/dev-workbench/components/flow-state/BusinessChainDesignViewport.jsx'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { businessChainMapState, projectBusinessChainMap, showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { singleChainDrawing } from '../../src/dev-workbench/config/devBusinessChainNotation.mjs'
import { createBusinessChainExport } from '../../src/dev-workbench/config/devBusinessChainExport.mjs'
import { businessChainHandoffView } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
import { CHAIN_DISPLAY_OPTIONS } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessScenes, sceneRoleLanes } from '../../src/dev-workbench/config/devBusinessScenes.mjs'
import { buildBusinessComposition } from '../../src/dev-workbench/config/devBusinessComposition.mjs'
import BusinessSceneLanes from '../../src/dev-workbench/components/flow-state/BusinessSceneLanes.jsx'
import '../../src/dev-workbench/components/flow-state/businessScenarioMap.css'
import { DEFAULT_DIAGRAM_ZOOM_MODE } from '../../src/common/components/diagram/mermaidViewport.mjs'
import { measureDiagramFit, measureOpeningAndOverview } from './diagramFitMeasurements.mjs'
import '../../src/dev-workbench/styles/dev-project-relationships.css'
import '../../src/dev-workbench/components/flow-state/businessChainDesigner.css'

const library = buildBusinessChainDesignLibrary(catalog)
function Chain({ chainKey, mode, layout, direction, layers }) {
  const [camera] = useState(createBusinessChainViewport)
  const fullscreenButtonRef = React.useRef(null)
  const [viewportSize, onViewportSizeChange] = useState({ width: 0, height: 0, fullWidth: 0, fullHeight: 0 })
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
  draft.presentation = { ...draft.presentation, layout, direction, mode }
  const map = businessChainMapState(draft, library)
  const projected = mode === 'overview' ? projectBusinessChainMap(draft, library, mode, { automaticLayout: true })
    : singleChainDrawing(draft, library, mode)
  const handoffView = businessChainHandoffView(catalog, library, map, mode, layers)
  return React.createElement(SplitLayout, {
    resizable: true,
    resizeRight: true,
    active: false,
    className: 'erp-chain-design__workspace',
    'data-library-visible': 'false',
    style: { height: 720 },
  }, React.createElement(DiagramViewer, {
    renderer: BusinessChainDesignCanvas,
    diagramKind: 'editor',
    notation: CHAIN_DISPLAY_OPTIONS[mode].notation,
    catalog,
    library,
    draft,
    map,
    projected,
    handoffView,
    viewMode: mode,
    layout,
    direction,
    layers,
    camera,
    viewportSize,
    onViewportSizeChange,
    cameraScope: chainKey,
    selectedRoles: [],
    setSelection() {},
    setNotice() {},
    readingSingleChain: chainKey !== 'all' && mode !== 'overview',
    fullscreenControl: { active: false, pane: false, toggle() {}, exit() {}, error: '' },
    fullscreenButtonRef,
    exportAction: { onClick() {} },
  }))
}

// Render every group, including actions beyond the first page of a section.
export async function measureLaneGroups(widths) {
  const scenes = buildBusinessScenes(catalog, library)
  const composition = buildBusinessComposition(catalog, library, scenes)
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;inset:0 auto auto 0;pointer-events:none;height:max-content'
  host.className = 'erp-scene'
  document.querySelector('.erp-scene').after(host)
  const root = createRoot(host)
  const results = []
  try {
    for (const scene of scenes) {
      const groups = []
      for (const section of scene.sections) {
        let start = 0
        do {
          const row = section.rows[start]
          const group = sceneRoleLanes(section, row)
          const key = [scene.key, section.key, start].join('/')
          if (group.visible[0] !== row || !row) throw new Error(`${key} 泳道缺少起始动作`)
          groups.push({ key, section, row, group })
          start += group.visible.length
          if (group.next !== section.rows[start]) throw new Error(`${key} 下一组动作不连续`)
        } while (start < section.rows.length)
      }
      flushSync(() => root.render(groups.map(({ key, section, row, group }) =>
        React.createElement(BusinessSceneLanes, { key, scene, section, row, group, composition }))))
      await document.fonts.ready
      for (const width of widths) {
        host.style.width = `${width}px`
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const boards = host.querySelectorAll('.erp-lanes__board, [data-approval-stage]')
        if (boards.length !== groups.length) throw new Error(`${scene.key} 岗位泳道数量不符`)
        boards.forEach((board, index) => {
          const { key, group } = groups[index]
          const lanes = board.hasAttribute('data-approval-stage')
          const actionSelector = lanes ? 'svg.erp-task-pool [data-graph-node][role="button"]' : '.erp-lanes__action'
          const roleSelector = lanes ? 'svg.erp-task-pool > g[data-lane]' : '.erp-lanes__track'
          const actions = [...board.querySelectorAll(actionSelector)].filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
          if (actions.length !== group.visible.length || board.querySelectorAll(roleSelector).length !== group.lanes.length) throw new Error(`${key} 泳道动作缺失`)
          results.push({ key: `lane-group/${key}/${width}`, fitOnly: true, fit: measureDiagramFit(board) })
        })
      }
    }
    return results
  } finally {
    root.unmount()
    host.remove()
  }
}

export async function measureNativeBatch(batch) {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'
  document.body.append(host)
  const root = createRoot(host)
  try {
    flushSync(() => root.render(batch.map(({ key, canvas }) => React.createElement('div', {
      key, style: { width: canvas.width ?? 1440 },
    }, canvas.graph
      ? React.createElement(DiagramViewer, {
        renderer: DevRelationshipCanvas,
        graph: canvas.graph,
        exampleKey: canvas.exampleKey,
        visible: true,
        presentation: { view: { direction: canvas.direction, mode: DEFAULT_DIAGRAM_ZOOM_MODE } },
      })
      : React.createElement(Chain, canvas)))))
    await document.fonts.ready
    // The splitter adjusts its track width after first paint, then the camera re-fits.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const fits = await measureOpeningAndOverview(host)
    return [...host.children].map((item, index) => {
      const { scopeEmpty, key } = batch[index]
      const viewport = item.querySelector('.erp-chain-design__viewport')
      if (!batch[index].canvas.graph && (!viewport?.clientWidth || !viewport.clientHeight)) {
        throw new Error(`${key} 链路画布未获得可用宽高`)
      }
      if (scopeEmpty) {
        if (!viewport || viewport.querySelector('[data-design-node], [data-design-edge], [data-readable-label]')) {
          throw new Error(`${key} 主线空视图与实际画布不符`)
        }
        return undefined
      }
      const project = batch[index].canvas.graph
      const paths = [...item.querySelectorAll(project ? 'path[data-graph-edge-kind]' : 'path.erp-chain-design__edge')]
      if (!project) {
        const surface = viewport.querySelector('.erp-chain-design__surface')
        const scale = new DOMMatrix(getComputedStyle(surface).transform).a
        const { svg } = createBusinessChainExport(surface, scale, { title: key, context: key, exportedAt: '几何核对' })
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        const exported = [...doc.querySelectorAll('[data-export-edge] > path')]
        if (doc.querySelector('parsererror') || exported.length !== paths.length ||
          exported.some((path, i) => path.getAttribute('d') !== paths[i].getAttribute('d')) ||
          doc.querySelectorAll('[data-export-node]').length !== viewport.querySelectorAll('[data-design-node]').length) {
          throw new Error(`${key} SVG 节点或路径与画布不一致`)
        }
      }
      if (project && paths.length !== project.edges.length) throw new Error(`${key} 项目图关系数不符`)
      const numbers = new Set()
      for (const path of paths) {
        const group = path.parentElement
        const label = `${key} ${project ? path.dataset.graphEdge : group.dataset.designEdgeKey}`
        const hit = group.querySelector(project ? 'path.erp-connections__hit' : 'path.erp-chain-design__edge-hit')
        const d = path.getAttribute('d')
        const marks = [...group.querySelectorAll(project ? 'g[data-wire-continuation]' : '.erp-chain-design__continuation')]
        if (hit?.getAttribute('d') !== d) throw new Error(`${label} 命中路径不一致`)
        if (d.split('M').length === 2 && !marks.length) continue
        const parts = d.split('M').slice(1)
        const number = Number(marks[0]?.textContent)
        if (parts.length !== 2 || marks.length !== 2 || !Number.isInteger(number) || number < 1 ||
          numbers.has(number) || marks[0].textContent !== marks[1].textContent) {
          throw new Error(`${label} 缺少唯一同号接续`)
        }
        numbers.add(number)
        for (const [i, part] of parts.entries()) {
          const segment = path.cloneNode()
          segment.setAttribute('d', `M${part}`)
          const tip = segment.getPointAtLength(i ? 0 : segment.getTotalLength())
          const mark = marks[i].querySelector('circle')
          const center = new DOMPoint(mark.cx.baseVal.value, mark.cy.baseVal.value)
            .matrixTransform(path.getScreenCTM().inverse().multiply(mark.getScreenCTM()))
          if (!mark.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
            Math.hypot(center.x - tip.x, center.y - tip.y) > 0.5) throw new Error(`${label} 接续标记未落在端点`)
        }
      }
      for (const target of item.querySelectorAll('[data-event-side]')) {
        const ring = target.querySelector('[data-notation-mark="end"] path')
        const path = item.querySelector(`[data-edge-to="${CSS.escape(target.dataset.designNode)}"] .erp-chain-design__edge`)
        if (!ring || !path) throw new Error(`${key} 结束事件缺少圆环或入线`)
        // 按用户看到的圆周验收。命中区和可见线共同停在原卡片边界也会留下空隙。
        const tip = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM())
          .matrixTransform(ring.getScreenCTM().inverse())
        const box = ring.getBBox()
        const distance = Math.hypot(tip.x - box.x - box.width / 2, tip.y - box.y - box.height / 2)
        const radius = (box.width + parseFloat(getComputedStyle(ring).strokeWidth)) / 2
        if (Math.abs(distance - radius) > 0.5) throw new Error(`${key} 结束事件箭头未接到圆周 ${distance}/${radius}`)
      }
      return fits[index]
    })
  } finally {
    root.unmount()
    host.remove()
  }
}
