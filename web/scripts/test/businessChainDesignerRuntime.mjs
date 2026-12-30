import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from './reactRuntime.mjs'
import { registerMermaidTestRenderer } from './mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { buildBusinessComposition } from '../../src/dev-workbench/config/devBusinessComposition.mjs'
import { buildBusinessScenes } from '../../src/dev-workbench/config/devBusinessScenes.mjs'

registerMermaidTestRenderer()
export const designLibrary = buildBusinessChainDesignLibrary(catalog)
export const scenes = buildBusinessScenes(catalog, designLibrary)
export const composition = buildBusinessComposition(catalog, designLibrary, scenes)

export async function createDesignerHarness(t) {
  const ui = await createReactTestHarness(t)
  // 共享工具会恢复全局变量，清理 portal 和监听器时须使用本例的窗口。
  t.after(async () => {
    const { runtimeWindow } = ui
    try {
      await ui.unmount()
      runtimeWindow.document.body.replaceChildren()
    } finally {
      await runtimeWindow.happyDOM.close()
    }
  })
  return ui
}

export async function renderDesigner(harness, { Designer, ...props }) {
  const { DevWorkspaceNavigation } = await import('../../src/dev-workbench/components/DevPageNav.jsx')
  return harness.render(h(
    MemoryRouter,
    { initialEntries: ['/__dev/flow-explorer?chain=all'] },
    h(DevWorkspaceNavigation, null, h(Designer, { ...props, library: designLibrary, composition }))
  ))
}
