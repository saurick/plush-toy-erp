import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { createReactTestHarness } from './reactRuntime.mjs'
import { registerMermaidTestRenderer } from './mermaidRuntime.mjs'

registerMermaidTestRenderer()

export async function setup(t) {
  const ui = await createReactTestHarness(t)
  // 共享工具负责卸载 React 并恢复全局变量。关闭本用例的独立窗口，释放 portal 和监听器。
  t.after(async () => {
    await ui.unmount()
    ui.runtimeWindow.document.body.replaceChildren()
    await ui.runtimeWindow.happyDOM.close()
  })
  // The connection legend subscribes to the document's font loading events.
  document.fonts ??= new window.EventTarget()
  const { default: Explorer } = await import('../../src/dev-workbench/pages/DevFlowExplorerPage.jsx')
  const { default: SidePanelLayout } = await import('../../src/common/components/layout/SidePanelLayout.jsx')
  const { BusinessMapNavigation } = await import('../../src/dev-workbench/components/flow-state/BusinessMapViewSwitch.jsx')
  const { DevWorkspaceNavigation } = await import('../../src/dev-workbench/components/DevPageNav.jsx')
  const { ERPThemeProvider } = await import('../../src/common/theme/erpTheme.jsx')
  let location
  let navigate
  function App() {
    location = useLocation()
    navigate = useNavigate()
    return h(
      Routes,
      null,
      h(
        Route,
        { element: h(BusinessMapNavigation) },
        h(Route, { path: '/__dev/flow-explorer', element: h(SidePanelLayout, { documentFlow: true }, h(Explorer)) })
      )
    )
  }
  let revision = 0
  const render = async (entry = '/__dev/flow-explorer?chain=all') => {
    await ui.render(
      h(
        MemoryRouter,
        {
          key: revision++,
          initialEntries: [entry],
          future: { v7_startTransition: true, v7_relativeSplatPath: true },
        },
        h(
          ERPThemeProvider,
          { browserStorageKey: 'flow-explorer-test-theme' },
          h(DevWorkspaceNavigation, null, h(App))
        )
      )
    )
    await ui.flush()
  }
  const click = async (name, within = document) => {
    const element = [...within.querySelectorAll('button,a,[role="menuitem"],label.ant-segmented-item')].find(
      (el) =>
        el.getAttribute('aria-label') === name ||
        el.textContent.replace(/\s/gu, '') === name
    )
    assert.ok(element, `找不到 ${name}`)
    await ui.act(async () => { element.click() })
    await ui.flush()
  }
  const back = async () => {
    await ui.act(() => navigate(-1))
    await ui.flush()
  }
  return { ui, render, click, back, location: () => location }
}
