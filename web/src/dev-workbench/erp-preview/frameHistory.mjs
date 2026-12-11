import {
  ERP_DESIGN_PREVIEW_DOCUMENT,
  isERPDesignPreviewDocument,
} from '../config/devERPDesignPreview.mjs'

// Keep the ERP router and task screens on the same history inside the iframe.
// Native replaceState reflects the URL without adding entries to the workbench's browser history.
export function isolateERPFrameHistory() {
  const native = window.history
  let entries = [{ state: null, url: window.location.href }]
  let index = 0

  const reflect = () =>
    native.replaceState(entries[index].state, '', entries[index].url)
  function entry(state, to) {
    const url = new URL(to ?? window.location.href, window.location.href)
    if (
      url.origin !== window.location.origin ||
      !isERPDesignPreviewDocument(url.pathname)
    ) {
      throw new DOMException('ERP 演示路由超出预览范围', 'SecurityError')
    }
    return { state: structuredClone(state), url: url.href }
  }

  const history = {
    get length() {
      return entries.length
    },
    get state() {
      return entries[index].state
    },
    scrollRestoration: 'manual',
    pushState(state, _title, to) {
      const next = entry(state, to)
      entries.splice(++index, entries.length, next)
      reflect()
    },
    replaceState(state, _title, to) {
      entries[index] = entry(state, to)
      reflect()
    },
    go(delta) {
      const target = index + delta
      if (!delta || target < 0 || target >= entries.length) return
      index = target
      reflect()
      const event = new PopStateEvent('popstate', { state: history.state })
      setTimeout(() => window.dispatchEvent(event), 0)
    },
    back() {
      history.go(-1)
    },
    forward() {
      history.go(1)
    },
  }
  Object.defineProperty(window, 'history', {
    value: history,
    configurable: true,
  })

  return {
    reset(path, routerState) {
      index = 0
      entries = [
        entry(
          { idx: 0, key: 'default', usr: routerState ?? null },
          ERP_DESIGN_PREVIEW_DOCUMENT + path
        ),
      ]
      reflect()
    },
  }
}
