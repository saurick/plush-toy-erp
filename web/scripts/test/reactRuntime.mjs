import assert from 'node:assert/strict'
import { register } from 'node:module'
import { setImmediate as nextTask } from 'node:timers/promises'
import { Window } from 'happy-dom'

let loaderRegistered = false

function registerJSXTestLoader() {
  if (loaderRegistered) return
  register('./jsxTestLoader.mjs', import.meta.url)
  loaderRegistered = true
}

function installTestDOM() {
  const runtimeWindow = new Window({
    url: 'http://127.0.0.1/erp/business-dashboard',
  })
  const nativeGetComputedStyle = runtimeWindow.getComputedStyle.bind(runtimeWindow)
  runtimeWindow.getComputedStyle = (element, ...args) => {
    const style = nativeGetComputedStyle(element, ...args)
    if (element.tagName !== 'TEXTAREA') return style
    // happy-dom leaves border:none widths as "initial"; browsers compute 0px.
    // Keep textarea autosizing arithmetic valid without changing authored CSS.
    const getPropertyValue = (name) => {
      const border = /^border-(top|right|bottom|left)-width$/u.exec(name)
      if (border && ['none', 'hidden'].includes(style.getPropertyValue(`border-${border[1]}-style`))) {
        return '0px'
      }
      return style.getPropertyValue(name)
    }
    return new Proxy(style, {
      get(target, property) {
        if (property === 'getPropertyValue') return getPropertyValue
        const border = typeof property === 'string' && /^border(Top|Right|Bottom|Left)Width$/u.exec(property)
        if (border) return getPropertyValue(`border-${border[1].toLowerCase()}-width`)
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }
  const globals = {
    window: runtimeWindow,
    document: runtimeWindow.document,
    DOMParser: runtimeWindow.DOMParser,
    innerWidth: runtimeWindow.innerWidth,
    innerHeight: runtimeWindow.innerHeight,
    scrollX: runtimeWindow.scrollX,
    scrollY: runtimeWindow.scrollY,
    HTMLElement: runtimeWindow.HTMLElement,
    HTMLBodyElement: runtimeWindow.HTMLBodyElement,
    HTMLHtmlElement: runtimeWindow.HTMLHtmlElement,
    Element: runtimeWindow.Element,
    Node: runtimeWindow.Node,
    Event: runtimeWindow.Event,
    ShadowRoot: runtimeWindow.ShadowRoot,
    SVGElement: runtimeWindow.SVGElement,
    Document: runtimeWindow.Document,
    DocumentFragment: runtimeWindow.DocumentFragment,
    MutationObserver: runtimeWindow.MutationObserver,
    ResizeObserver: runtimeWindow.ResizeObserver,
    // Browser components must use the DOM's capabilities, not Node's ref-counted ports.
    MessageChannel: runtimeWindow.MessageChannel,
    localStorage: runtimeWindow.localStorage,
    sessionStorage: runtimeWindow.sessionStorage,
    navigator: runtimeWindow.navigator,
    AbortController: runtimeWindow.AbortController,
    getComputedStyle: runtimeWindow.getComputedStyle.bind(runtimeWindow),
    requestAnimationFrame:
      runtimeWindow.requestAnimationFrame.bind(runtimeWindow),
    cancelAnimationFrame:
      runtimeWindow.cancelAnimationFrame.bind(runtimeWindow),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const previousDescriptors = new Map(
    Object.keys(globals).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ])
  )
  Object.entries(globals).forEach(([key, value]) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value,
      writable: true,
    })
  })

  return {
    runtimeWindow,
    restore() {
      runtimeWindow.happyDOM.cancelAsync()
      previousDescriptors.forEach((descriptor, key) => {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor)
        } else {
          delete globalThis[key]
        }
      })
    },
  }
}

export async function createReactTestHarness(t) {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ act }, { createRoot }] = await Promise.all([
    import('react'),
    import('react-dom/client'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let mounted = true
  const unmount = async () => {
    if (!mounted) return
    mounted = false
    await act(async () => root.unmount())
  }
  t.after(async () => {
    await unmount()
    container.remove()
    dom.restore()
  })
  const flush = () => act(async () => nextTask())
  return {
    container,
    runtimeWindow: dom.runtimeWindow,
    act,
    async selectOption(label, optionLabel) {
      const input = [...container.querySelectorAll('[role="combobox"]')]
        .find((control) => control.getAttribute('aria-label') === label)
      assert.ok(input, `缺少下拉筛选：${label}`)
      const selector = input.closest('.ant-select').querySelector('.ant-select-selector')
      await act(() => selector.dispatchEvent(new dom.runtimeWindow.MouseEvent('mousedown', { bubbles: true })))
      await flush()
      const option = [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')]
        .find((item) => item.textContent.trim() === optionLabel)
      assert.ok(option, `缺少选项：${label} / ${optionLabel}`)
      await act(() => option.click())
      await flush()
    },
    render: (element) => act(async () => root.render(element)),
    flush,
    unmount,
  }
}

export { registerJSXTestLoader, installTestDOM }
