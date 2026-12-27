import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConfigProvider, Modal } from 'antd'
import { deferSplitMeasure } from '../layout/splitMeasure.mjs'
import { canRestoreOverlayFocus, OverlayScopeContext } from './OverlayScopeContext.mjs'
import ScopedOverlayDialog from './ScopedOverlayDialog.jsx'
import { createCenteredModalApi } from '../../utils/antdApp.js'
import './overlay-scope.css'

export default function OverlayScopeProvider({ enabled: paneEnabled, visible, portalScoped = false, portalContainer, embedded = false, inlinePopups = false, containerRef, layoutKey, scopeKey, onInteract, onGuardChange, children }) {
  const enabled = embedded || paneEnabled
  const parent = useContext(ConfigProvider.ConfigContext)
  const inheritedPopup = parent.getPopupContainer
  const [host] = useState(() => document.createElement('div'))
  const [chromeHost] = useState(() => document.createElement('div'))
  const mount = useRef(null)
  const latest = useRef(null)
  latest.current = { enabled, visible, portalScoped, onInteract, onGuardChange }
  const [nativeModal, holder] = Modal.useModal()
  const handles = useRef(new Set())
  const guards = useRef(new Map())
  const confirmingLeave = useRef(false)
  const confirmLeave = useCallback(async (options) => {
    if (confirmingLeave.current) return false
    confirmingLeave.current = true
    try {
      for (const guard of [...guards.current.values()].toReversed()) if (!(await guard(options))) return false
      return true
    } finally {
      confirmingLeave.current = false
    }
  }, [])
  const registerGuard = useCallback((owner, guard) => {
    guards.current.set(owner, guard)
    latest.current.onGuardChange?.(confirmLeave)
    return () => {
      if (guards.current.get(owner) === guard) guards.current.delete(owner)
      latest.current.onGuardChange?.(guards.current.size ? confirmLeave : null)
    }
  }, [confirmLeave])
  const focusScope = useRef(null)
  const measureGeometry = useRef(null)
  const chromeControls = useRef(new Set())
  const observeGeometry = useRef(null)
  const registerChromeControl = useCallback((anchor, control, boundary) => {
    const entry = { anchor, control, boundary }
    chromeControls.current.add(entry)
    observeGeometry.current?.()
    measureGeometry.current?.()
    return () => {
      chromeControls.current.delete(entry)
      observeGeometry.current?.()
      measureGeometry.current?.()
    }
  }, [])
  focusScope.current = { enabled, visible, containerRef, host }
  // 容器已经创建，初次挂载浮层不必等待触发元素；参数仍用于继承外层容器规则。
  const getPopupContainer = useCallback((...args) => {
    const [trigger] = args
    const pane = containerRef.current
    if (trigger && chromeHost.contains(trigger)) return chromeHost
    if (inlinePopups && trigger && pane?.contains(trigger)) return inheritedPopup?.(trigger) ?? host
    if ((portalScoped || latest.current.enabled || !latest.current.visible) && (!trigger || pane?.contains(trigger) || host.contains(trigger))) return host
    return inheritedPopup?.(trigger) || document.body
  }, [containerRef, host, chromeHost, inheritedPopup, inlinePopups, portalScoped])
  useLayoutEffect(() => {
    host.className = 'app-overlay-scope'
    chromeHost.className = 'app-overlay-chrome'
    // 工作区收起控件独立于栏背景和浮层栈的隔离，不解除业务内容的 inert。
    const parentContainer = embedded ? mount.current : portalContainer ?? document.body
    parentContainer.append(host, chromeHost)
    const interact = () => latest.current.onInteract?.()
    host.addEventListener('pointerdown', interact)
    host.addEventListener('focusin', interact)
    chromeHost.addEventListener('pointerdown', interact)
    chromeHost.addEventListener('focusin', interact)
    return () => {
      host.removeEventListener('pointerdown', interact)
      host.removeEventListener('focusin', interact)
      chromeHost.removeEventListener('pointerdown', interact)
      chromeHost.removeEventListener('focusin', interact)
      host.remove()
      chromeHost.remove()
    }
  }, [host, chromeHost, portalContainer, embedded])
  useLayoutEffect(() => {
    const pane = containerRef.current
    const setGeometry = (name, value, includePane = true) => {
      for (const target of [host, includePane ? pane : null, chromeHost]) {
        if (!target) continue
        const property = `--app-overlay-${name}`
        if (value === undefined) target.style.removeProperty(property)
        else if (target.style.getPropertyValue(property) !== value) target.style.setProperty(property, value)
      }
    }
    host.hidden = !visible
    chromeHost.hidden = !enabled || !visible
    // 内嵌弹层和背景是同级节点，随所在内容区一起滚动、裁切，不再按视口坐标定位。
    if (!enabled || !visible || embedded) {
      for (const name of ['left', 'top', 'width', 'height']) setGeometry(name)
      host.style.removeProperty('--app-overlay-chrome-height')
      return undefined
    }
    let frame = 0
    let disposed = false
    const measure = () => {
      frame = 0
      const resizing = deferSplitMeasure(pane, schedule)
      // 只有栏内全屏内容需要逐帧继承坐标。挂在独立容器的弹层和收起按钮单独跟随。
      const inlineSurface = resizing && pane.querySelector('[role="dialog"], [popover="manual"]')
      if (resizing && !inlineSurface && !host.childElementCount && !chromeControls.current.size) return
      const rect = enabled && pane ? pane.getBoundingClientRect() : { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
      const controls = [...chromeControls.current].filter(({ anchor }) => anchor.isConnected && anchor.getClientRects().length).map((entry) => ({ ...entry, rect: entry.anchor.getBoundingClientRect(), boundaryRect: entry.boundary?.getBoundingClientRect() }))
      let chromeHeight = 0
      for (const entry of controls) {
        const top = Math.max(8, entry.rect.top - rect.y)
        entry.top = Math.min(top, Math.max(0, rect.height - entry.rect.height))
        entry.right = Math.max(0, rect.x + rect.width - entry.rect.right)
        chromeHeight = Math.max(chromeHeight, entry.top + entry.rect.height + 8, (entry.boundaryRect?.bottom ?? entry.rect.bottom) - rect.y)
      }
      host.hidden = !visible
      for (const [name, value] of Object.entries({ left: rect.x, top: rect.y, width: rect.width, height: rect.height })) {
        setGeometry(name, `${value}px`, !resizing || Boolean(inlineSurface))
      }
      const height = `${Math.min(rect.height, chromeHeight)}px`
      if (host.style.getPropertyValue('--app-overlay-chrome-height') !== height) host.style.setProperty('--app-overlay-chrome-height', height)
      for (const { control, rect: box, top, right } of controls) {
        for (const [name, value] of Object.entries({ top, right, width: box.width, height: box.height })) {
          if (control.style[name] !== `${value}px`) control.style[name] = `${value}px`
        }
      }
    }
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(measure) }
    const flush = () => {
      cancelAnimationFrame(frame)
      measure()
    }
    const scroll = (event) => {
      const { target } = event
      if (target === document || target === window || (target instanceof Element && target !== pane && target.contains(pane))) schedule()
    }
    measureGeometry.current = flush
    measure()
    const resize = new ResizeObserver(schedule)
    const observe = () => {
      resize.disconnect()
      for (const target of new Set([pane, ...[...chromeControls.current].flatMap(({ anchor, boundary }) => [anchor, boundary])])) if (target) resize.observe(target)
    }
    observeGeometry.current = observe
    observe()
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', scroll, true)
    return () => {
      disposed = true
      resize.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', scroll, true)
      cancelAnimationFrame(frame)
      measureGeometry.current = null
      observeGeometry.current = null
      host.style.removeProperty('--app-overlay-chrome-height')
      for (const name of ['left', 'top', 'width', 'height']) setGeometry(name)
    }
  }, [containerRef, host, chromeHost, enabled, visible, embedded])
  useLayoutEffect(() => { measureGeometry.current?.() }, [layoutKey])
  const modal = useMemo(() => createCenteredModalApi(Object.fromEntries([
    ...['confirm', 'info', 'success', 'warning', 'error'].map((method) => [method, (config = {}) => {
      const scoped = (latest.current.portalScoped || latest.current.enabled || !latest.current.visible) && config.getContainer === undefined
      const trigger = document.activeElement
      const instance = nativeModal[method]({
        ...config,
        getContainer: config.getContainer ?? (scoped ? host : document.body),
        focusTriggerAfterClose: scoped ? false : config.focusTriggerAfterClose,
        modalRender: (content) => {
          const body = scoped ? <ScopedOverlayDialog mask={config.mask !== false}>{content}</ScopedOverlayDialog> : content
          return config.modalRender ? config.modalRender(body) : body
        },
        afterClose: () => {
          handles.current.delete(instance)
          if (scoped && config.focusTriggerAfterClose !== false) {
            // The command dialog releases background isolation as its holder unmounts.
            window.requestAnimationFrame(() => {
              const focus = document.activeElement
              if (focus !== document.body && focus !== trigger && !host.contains(focus)) return
              if (canRestoreOverlayFocus(focusScope.current) && trigger?.isConnected) trigger.focus?.({ preventScroll: true })
            })
          }
          config.afterClose?.()
        },
      })
      handles.current.add(instance)
      return instance
    }]),
    ['destroyAll', () => { handles.current.forEach((instance) => instance.destroy()); handles.current.clear() }],
  ])), [host, nativeModal])
  useEffect(() => () => modal.destroyAll(), [modal, scopeKey])
  const value = useMemo(() => ({ enabled, visible, portalScoped, containerRef, host, chromeHost, modal, registerGuard, registerChromeControl, scopeKey }), [enabled, visible, portalScoped, containerRef, host, chromeHost, modal, registerGuard, registerChromeControl, scopeKey])
  const modalConfig = useMemo(() => enabled ? ({
    ...parent.modal,
    style: { ...parent.modal?.style, maxWidth: 'calc(var(--erp-overlay-width, 100vw) - 32px)' },
    styles: {
      ...parent.modal?.styles,
      content: { ...parent.modal?.styles?.content, maxHeight: 'calc(var(--erp-overlay-height, 100dvh) - var(--erp-modal-viewport-gap, 32px))', display: 'flex', flexDirection: 'column' },
      body: { ...parent.modal?.styles?.body, minHeight: 0, overflowY: 'auto' },
    },
  }) : parent.modal, [enabled, parent.modal])
  return (
    <OverlayScopeContext.Provider value={value}>
      <ConfigProvider getPopupContainer={getPopupContainer} modal={modalConfig}>
        {children}
        {embedded && <div ref={mount} className="app-overlay-mount" />}
        {holder}
      </ConfigProvider>
    </OverlayScopeContext.Provider>
  )
}
