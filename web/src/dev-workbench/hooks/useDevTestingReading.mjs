import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useWorkbenchPanelFocus } from '../components/WorkbenchPattern.jsx'

export const DevTestingReadingContext = createContext(null)

export function useDevTestingReading() {
  return useContext(DevTestingReadingContext)
}

export function useDevTestingReportSearch() {
  const reading = useDevTestingReading()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  // 从执行记录打开的报告要保留来源，否则切换阶段会把侧栏变成整页。
  const update = useCallback((next, options) => setParams(next, { state, ...options }), [setParams, state])
  return reading || [params, update]
}

// 分栏切换时来源可能重新排版，关闭后恢复发起处和原先对照的行。
export function useReportPanelFocus(open) {
  const focus = useWorkbenchPanelFocus()
  const origin = useRef(null)
  useLayoutEffect(() => {
    if (open || !origin.current) return undefined
    const { trigger, top } = origin.current
    const frame = window.requestAnimationFrame(() => {
      if (trigger.isConnected) window.scrollTo({ top, behavior: 'instant' })
      origin.current = null
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])
  return {
    ...focus,
    remember(trigger) {
      origin.current = { trigger, top: window.scrollY }
      focus.remember(trigger)
    },
  }
}
