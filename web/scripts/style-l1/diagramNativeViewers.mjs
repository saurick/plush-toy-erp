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
import { businessChainHandoffView } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessScenes, sceneRoleLanes } from '../../src/dev-workbench/config/devBusinessScenes.mjs'
import { buildBusinessComposition } from '../../src/dev-workbench/config/devBusinessComposition.mjs'
import BusinessSceneLanes from '../../src/dev-workbench/components/flow-state/BusinessSceneLanes.jsx'
import '../../src/dev-workbench/components/flow-state/businessScenarioMap.css'
import { measureDiagramFit } from './diagramFitMeasurements.mjs'
import '../../src/dev-workbench/styles/dev-project-relationships.css'
import '../../src/dev-workbench/components/flow-state/businessChainDesigner.css'

const library = buildBusinessChainDesignLibrary(catalog)
function Chain({ chainKey, mode, layout, direction, layers }) {
  const [camera] = useState(createBusinessChainViewport)
  const [viewportSize, onViewportSizeChange] = useState({ width: 0, height: 0, fullWidth: 0, fullHeight: 0 })
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
  draft.presentation = { ...draft.presentation, layout, direction, mode }
  const map = businessChainMapState(draft, library)
  const projected = projectBusinessChainMap(draft, library, mode, { automaticLayout: true })
  const handoffView = businessChainHandoffView(catalog, library, map, mode, layers)
  return React.createElement(SplitLayout, {
    resizable: true, resizeRight: true, active: false,
    className: 'erp-chain-design__workspace', 'data-library-visible': 'false', style: { height: 720 },
  }, React.createElement(DiagramViewer, {
    renderer: BusinessChainDesignCanvas,
    diagramKind: 'editor',
    notation: 'dependency',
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
    readingSingleChain: chainKey !== 'all',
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
        presentation: { view: { direction: canvas.direction, mode: 'fit-all' } },
      })
      : React.createElement(Chain, canvas)))))
    await document.fonts.ready
    // The splitter adjusts its track width after first paint, then the camera re-fits.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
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
      return measureDiagramFit(item)
    })
  } finally {
    root.unmount()
    host.remove()
  }
}
