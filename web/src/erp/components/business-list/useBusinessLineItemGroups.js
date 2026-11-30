import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

export function lineItemFieldIndex(name, prefix = 'items') {
  const path = Array.isArray(prefix) ? prefix : [prefix]
  if (!Array.isArray(name) || !path.every((value, index) => name[index] === value)) return null
  const index = name[path.length]
  return Number.isInteger(index) && index >= 0 ? index : null
}

function equalCounts(left, right) {
  return left.size === right.size && [...left].every(([key, count]) => right.get(key) === count)
}

const EMPTY_COUNTS = new Map()
const emptySnapshot = () => EMPTY_COUNTS
const emptySubscribe = () => () => {}

function createErrorCounts() {
  let counts = EMPTY_COUNTS
  const listeners = new Set()
  return {
    getSnapshot: () => counts,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    update: (next) => {
      if (equalCounts(counts, next)) return
      counts = next
      listeners.forEach((listener) => listener())
    },
  }
}

// 校验数量只更新标题与定位按钮，避免输入时重绘整张明细表。
export function useBusinessLineItemGroupErrors(controller) {
  return useSyncExternalStore(controller?.errors.subscribe || emptySubscribe, controller?.errors.getSnapshot || emptySnapshot, emptySnapshot)
}

export function useBusinessLineItemErrorCount(store, index) {
  return useSyncExternalStore(store?.subscribe || emptySubscribe, () => store?.getSnapshot().get(index) || 0, () => 0)
}

export default function useBusinessLineItemGroups({ form, groups, name = 'items' }) {
  const [root, attachRoot] = useState(null)
  const current = useRef(groups)
  current.current = groups
  const signature = groups.map(({ id, indexes }) => `${id}:${indexes.join(',')}`).join('|')
  const [errors] = useState(createErrorCounts)
  const [lineErrors] = useState(createErrorCounts)

  useEffect(() => {
    if (!root) return undefined
    let queued = false
    let disposed = false
    const update = () => {
      queued = false
      if (disposed) return
      const counts = new Map()
      const rowCounts = new Map()
      const indexGroups = new Map()
      for (const group of current.current) {
        for (const index of group.indexes) indexGroups.set(index, group.id)
      }
      for (const field of form.getFieldsError()) {
        if (!field.errors.length) continue
        const index = lineItemFieldIndex(field.name, name)
        const id = indexGroups.get(index)
        if (index !== null) rowCounts.set(index, (rowCounts.get(index) || 0) + 1)
        if (id !== undefined) counts.set(id, (counts.get(id) || 0) + 1)
      }
      errors.update(counts)
      lineErrors.update(rowCounts)
    }
    const schedule = () => {
      if (queued) return
      queued = true
      queueMicrotask(update)
    }
    const observer = new MutationObserver(schedule)
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-invalid'] })
    update()
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [errors, form, lineErrors, name, root, signature])

  return { rootRef: attachRoot, fieldName: name, errors, lineErrors }
}
