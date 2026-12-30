import { useCallback, useEffect, useRef, useState } from 'react'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

const itemKey = (item) => item.id ?? item.key

// A slot retains one query. Cursors are based on fetched batches, never on the number of distinct rows displayed.
export default function useAppendPages({
  active,
  queryKey,
  slot = 'list',
  refreshKey = 0,
  loadPage,
  getItemKey = itemKey,
  errorLabel,
}) {
  const [entries, setEntries] = useState(() => new Map())
  const cache = useRef(entries)
  const request = useRef(null)
  const readPage = useRef(loadPage)
  const identify = useRef(getItemKey)
  readPage.current = loadPage
  identify.current = getItemKey
  const entry = entries.get(slot)
  const current = entry?.queryKey === queryKey ? entry : null

  const save = useCallback((entry) => {
    const next = new Map(cache.current)
    next.set(slot, entry)
    cache.current = next
    setEntries(next)
  }, [slot])

  const read = useCallback(async (append) => {
    if (!active || request.current) return false
    const cached = cache.current.get(slot)
    const previous = cached?.queryKey === queryKey ? cached : null
    if (append && previous?.page?.nextCursor == null) return false
    const controller = new AbortController()
    request.current = controller
    const base = { queryKey, refreshKey, page: previous?.page, error: '', appendError: '' }
    // 续载重试时保留原行占位，避免 WebKit 在新行到达前缩短滚动区并夹回阅读位置。
    save({
      ...base,
      refreshKey: previous?.refreshKey,
      pending: append ? 'append' : 'initial',
      appendError: append ? previous.appendError : '',
    })
    try {
      const rows = new Map(append ? base.page.items.map((item) => [identify.current(item), item]) : [])
      const target = append ? 0 : base.page?.items.length ?? 0
      let cursor = append ? base.page.nextCursor : undefined
      let batch
      do {
        batch = await readPage.current({ cursor, signal: controller.signal })
        if (controller.signal.aborted) return false
        for (const item of batch.items) rows.set(identify.current(item), item)
        const next = batch.items.length > 0 && batch.nextCursor !== cursor ? batch.nextCursor : null
        batch = { ...batch, nextCursor: next }
        cursor = next
      } while (cursor != null && rows.size < target)
      save({ ...base, page: { ...batch, items: [...rows.values()] } })
      return true
    } catch (failure) {
      if (controller.signal.aborted) return false
      const accessLost = isReadAccessDenied(failure)
      const message = getActionErrorMessage(failure, errorLabel)
      save({
        ...base,
        page: accessLost ? null : base.page,
        error: !append || accessLost ? message : '',
        appendError: append && !accessLost ? message : '',
      })
      return false
    } finally {
      if (request.current === controller) request.current = null
    }
  }, [active, errorLabel, queryKey, refreshKey, save, slot])

  useEffect(() => {
    if (!active) return undefined
    const previous = cache.current.get(slot)
    if (previous?.queryKey !== queryKey || previous.refreshKey !== refreshKey ||
      (!previous.page && !previous.error)) {
      read(false)
    }
    return () => {
      if (!request.current) return
      request.current.abort()
      request.current = null
      const pending = cache.current.get(slot)
      if (pending?.pending) save({ ...pending, pending: '' })
    }
  }, [active, queryKey, read, refreshKey, save, slot])

  const loadMore = useCallback(() => read(true), [read])
  const reload = useCallback(() => read(false), [read])
  return {
    page: current?.page,
    loading: Boolean(active && (!current || current.pending === 'initial')),
    appending: current?.pending === 'append',
    error: current?.error || '',
    appendError: current?.appendError || '',
    loadMore,
    reload,
  }
}
