import { createContext, useContext, useLayoutEffect, useState } from 'react'

export const ConnectionLegendContext = createContext(null)
export const DiagramLegendVisibilityContext = createContext(null)

export function useDiagramLegendVisibility() {
  return useContext(DiagramLegendVisibilityContext)
}

export function useConnectionLegend() {
  return useContext(ConnectionLegendContext)?.legend
}

export function useConnectionLegendId() {
  return useContext(ConnectionLegendContext)?.legendId
}

// 专用图形保留自己的关系语义，复用预览、多选、逐条查看和返回行为。
export function useDiagramLegendSelection(groups, byId, selectedEdgeKey) {
  const [selection, select] = useState([])
  const [single, inspect] = useState(selectedEdgeKey ?? null)
  // 外部切换或清除转换时同步图例，保留此前勾选的线型和独立的临时查阅。
  useLayoutEffect(() => {
    inspect(selectedEdgeKey ?? null)
  }, [selectedEdgeKey])
  const [preview, hover] = useState(null)
  const active = byId.get(single)
  const focused = byId.get(preview?.key) || (!preview?.kind && active)
  const chosen = new Set(active ? [] : selection)
  if (preview?.kind) chosen.add(preview.kind)
  const hits = focused
    ? [focused]
    : [...new Set([...chosen].flatMap((kind) => groups.get(kind) || []))]
  const choose = (kind) => {
    hover(null)
    inspect(null)
    select(
      active
        ? [kind]
        : selection.includes(kind)
          ? selection.filter((k) => k !== kind)
          : [...selection, kind]
    )
  }
  const focus = (key) => {
    if (!byId.has(key)) return
    hover(null)
    inspect((current) => (current === key ? null : key))
  }
  const clear = () => {
    hover(null)
    inspect(null)
    select([])
  }
  const reset = () => {
    hover(null)
    if (single) inspect(null)
    else if (selection.length) clear()
    else return false
    return true
  }
  return { selection, select, active, preview, hover, inspect, hits, focused, choose, focus, clear, reset }
}
