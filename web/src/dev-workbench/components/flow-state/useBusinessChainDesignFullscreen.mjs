import { useLayoutEffect, useRef } from 'react'
import useDiagramFullscreen from '@/common/components/diagram/useDiagramFullscreen.js'
import { hasVisibleOverlayPopup } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { isolateOverlaySiblings, lockOverlayScroll } from '@/common/components/overlay/ScopedOverlayDialog.jsx'

// 只在同一张图上接续取景。切向、重新分区或隐藏画布后不沿用旧坐标。
function captureDrawing(workspace) {
  const surface = workspace.querySelector('.erp-chain-design__surface')
  if (!surface?.offsetWidth || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  return { surface, rect: surface.getBoundingClientRect(), width: surface.offsetWidth, height: surface.offsetHeight }
}

function glideIntoView(previous) {
  const { surface, rect, width, height } = previous
  if (!surface.isConnected || surface.offsetWidth !== width || surface.offsetHeight !== height) return
  const sheet = surface.parentElement.getBoundingClientRect()
  const destination = surface.style.transform
  // 顶层元素已移动。用原图的可见位置作为过渡起点，后续窗口尺寸变化沿用实际取景。
  surface.style.transform = `translate(${rect.x - sheet.x}px, ${rect.y - sheet.y}px) scale(${rect.width / width})`
  // 读取起始变换，确保浏览器不会将两次写入合并。
  surface.getBoundingClientRect()
  surface.dataset.entering = ''
  surface.style.transform = destination
  if (!surface.getAnimations().some((animation) => animation.transitionProperty === 'transform')) {
    delete surface.dataset.entering
    return
  }
  const events = new AbortController()
  const finish = () => {
    events.abort()
    delete surface.dataset.entering
  }
  const options = { capture: true, signal: events.signal }
  for (const type of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(type, finish, options)
  surface.addEventListener('transitionend', (event) => {
    if (event.target === surface && event.propertyName === 'transform') finish()
  }, options)
  return finish
}

export default function useBusinessChainDesignFullscreen() {
  const workspaceRef = useRef(null)
  const buttonRef = useRef(null)
  const positionsRef = useRef([])
  const entry = useRef(null)
  const stopMotion = useRef(null)

  const fullscreenControl = useDiagramFullscreen(workspaceRef, {
    afterEnter() {
      if (entry.current) stopMotion.current = glideIntoView(entry.current)
      entry.current = null
    },
    onRejected() { entry.current = null },
    beforeEnter() {
      const workspace = workspaceRef.current
      entry.current = captureDrawing(workspace)
      const positions = [...workspace.querySelectorAll('.erp-chain-design__viewport, .erp-chain-design__library-list')]
      for (let node = workspace; node; node = node.parentElement) positions.push(node)
      positionsRef.current = positions.map((node) => [node, node.scrollTop, node.scrollLeft])
    },
  })
  const { active: fullscreen, exit } = fullscreenControl

  useLayoutEffect(() => {
    if (!fullscreen) return undefined
    const workspace = workspaceRef.current
    const button = buttonRef.current
    const releases = [
      isolateOverlaySiblings(workspace, document.getElementById('root')),
      lockOverlayScroll(document.body),
    ]
    for (let node = workspace.parentElement; node && node !== document.body; node = node.parentElement) {
      if (/auto|scroll/u.test(getComputedStyle(node).overflowY)) releases.push(lockOverlayScroll(node))
    }
    button?.focus({ preventScroll: true })
    let popupEscape = null
    const captureEscape = (event) => {
      if (event.key !== 'Escape') return
      const popup = [...document.querySelectorAll('.ant-popover:not(.ant-popover-hidden), .ant-dropdown:not(.ant-dropdown-hidden)')]
        .some((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      popupEscape = hasVisibleOverlayPopup() || popup ? event : null
    }
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing || (!workspace.contains(event.target) && event.target !== document.body)) return
      if (event.key === 'Escape' && event !== popupEscape) {
        event.preventDefault()
        exit()
      }
      if (event.key !== 'Tab') return
      const controls = [...workspace.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
        .filter((node) => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length)
      const first = controls[0]
      const last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', captureEscape, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      stopMotion.current?.()
      stopMotion.current = null
      window.removeEventListener('keydown', captureEscape, true)
      window.removeEventListener('keydown', onKeyDown)
      releases.toReversed().forEach((release) => release())
      // 已经重新进入全屏时，不能再用上次退出的位置覆盖当前取景。
      requestAnimationFrame(() => {
        if (!workspace.isConnected || document.fullscreenElement) return
        positionsRef.current.forEach(([node, top, left]) => {
          node.scrollTop = top
          node.scrollLeft = left
        })
        button?.focus({ preventScroll: true })
      })
    }
  }, [fullscreen, exit])

  return { fullscreenControl, workspaceRef, buttonRef }
}
