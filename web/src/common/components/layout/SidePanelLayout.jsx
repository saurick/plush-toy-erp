import React, { createContext, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import SplitLayout from './SplitLayout.jsx'
import './sidePanelLayout.css'

export const SidePanelContext = createContext(null)

// 切换栏宽可能让表格重新挂载。只在原工作区找唯一可见的同名入口。
function findOrigin(source, original) {
  if (!source || !original) return null
  if (source.contains(original)) return original
  const attribute = ['id', 'data-row-key', 'aria-label'].find((name) => original.getAttribute(name))
  if (!attribute) return null
  const candidates = [...source.querySelectorAll(`${original.tagName}[${attribute}]`)]
    .filter((node) => node.getAttribute(attribute) === original.getAttribute(attribute) && node.getClientRects().length)
  return candidates.length === 1 ? candidates[0] : null
}

// 一个工作区只展示最后打开的一层。按原顺序保留上一级的表单、滚动位置和返回入口。
export default function SidePanelLayout({ children, storageKey, compactHeader, documentFlow = false }) {
  const id = useId()
  const source = useRef(null)
  const origin = useRef(null)
  const sourceTop = useRef(null)
  const [target, setTarget] = useState(null)
  const [entries, setEntries] = useState([])
  const [maximizedKey, setMaximizedKey] = useState(null)
  const [fitsSplit, setFitsSplit] = useState(false)
  const register = useCallback((key) => {
    if (source.current?.contains(document.activeElement)) {
      origin.current = document.activeElement
      if (documentFlow) sourceTop.current = window.scrollY
    }
    setEntries((items) => [...items, { key }])
    return () => {
      setEntries((items) => items.filter((item) => item.key !== key))
      setMaximizedKey((prev) => (prev === key ? null : prev))
    }
  }, [documentFlow])
  const update = useCallback((key, options) => {
    setEntries((items) => items.map((item) => item.key === key ? { key, ...options } : item))
  }, [])
  const current = entries.at(-1)
  const active = Boolean(current)
  const currentKey = current?.key ?? null
  const maximized = Boolean(active && currentKey && maximizedKey === currentKey)
  const setMaximized = useCallback((next) => {
    setMaximizedKey((prev) => {
      if (!currentKey) return null
      const value = typeof next === 'function' ? next(prev === currentKey) : Boolean(next)
      return value ? currentKey : prev === currentKey ? null : prev
    })
  }, [currentKey])
  const toggleMaximized = useCallback(() => {
    setMaximized((prev) => !prev)
  }, [setMaximized])
  const purpose = current?.purpose
  const preferenceKey = active && storageKey ? (purpose ? `${storageKey}:${purpose}` : storageKey) : undefined
  // 未声明分栏比例的专用工具仍按其内容宽度打开，如图形说明和诊断证据。
  const preferred = !purpose && current?.initialRatio == null ? current?.width : undefined
  // 展开与收起会切换滚动容器。恢复原行的可见性，不抢走其他工作区的焦点。
  useLayoutEffect(() => {
    const restore = () => {
      // 用户点页签离开当前详情时，滚动位置由新视图接管，不能再滚回原记录。
      const focus = document.activeElement
      if (!active && documentFlow && source.current?.contains(focus) && focus?.closest('[role="tab"][aria-selected="true"]')) return
      const node = findOrigin(source.current, origin.current)
      if (!node?.getClientRects().length) return
      // 单栏查阅时来源暂时退出文档流，浏览器会把页面滚动量压到零。
      if (!active && sourceTop.current != null && window.scrollY !== sourceTop.current) {
        window.scrollTo({ top: sourceTop.current, behavior: 'instant' })
      }
      if (!active && (document.activeElement === document.body || target?.contains(document.activeElement))) node.focus({ preventScroll: true })
      // 自行定位来源的画布只平移内部视口，分栏不能再次滚动外层页面。
      if (node.closest('[data-panel-reveal="local"]')) return
      const box = node.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      if (!node.contains(hit)) node.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    if (!active) restore()
    const frame = requestAnimationFrame(() => {
      restore()
      if (!active) {
        origin.current = null
        sourceTop.current = null
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [active, documentFlow, target])
  const context = useMemo(() => ({
    register,
    update,
    target,
    selected: currentKey,
    maximized,
    setMaximized,
    toggleMaximized,
    sourceVisible: !currentKey || (fitsSplit && !maximized),
  }), [register, update, target, currentKey, maximized, setMaximized, toggleMaximized, fitsSplit])

  return (
    <SidePanelContext.Provider value={context}>
      <SplitLayout
        resizable
        active={active}
        onCapacityChange={active ? setFitsSplit : undefined}
        resizeRight
        storageKey={preferenceKey}
        className="app-side-layout"
        data-document-flow={documentFlow || undefined}
        data-panel-maximized={maximized ? 'true' : undefined}
        min={current?.min ?? 360}
        max={current?.max}
        maxRatio={current?.maxRatio}
        minOther={current?.minOther ?? (documentFlow ? 640 : 420)}
        initialRatio={current?.initialRatio ?? 0.35}
        initial={preferred == null ? undefined : (available) => Math.min(preferred, available * 0.58)}
        label="调整右侧面板宽度"
        controls={id}
      >
        <div
          className="app-side-source"
          ref={source}
          inert={entries.some((item) => item.locked) ? '' : undefined}
          onClickCapture={(event) => {
            if (event.currentTarget.contains(event.target)) origin.current = event.target.closest('button, a, [tabindex], tr')
          }}
        >
          {children}
        </div>
        <div className="app-side-target" id={id} hidden={!active}>
          {active && compactHeader && <div className="app-side-compact-header">{compactHeader}</div>}
          <div ref={setTarget} className="app-side-content" />
        </div>
      </SplitLayout>
    </SidePanelContext.Provider>
  )
}
