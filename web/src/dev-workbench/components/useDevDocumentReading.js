import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { DEV_DOCS_ROUTE, DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'

const READING_ENTRY = 'devDocumentReading'

function currentEntry(key) {
  const entry = window.history.state
  return (entry?.key ?? 'default') === key ? (entry ?? {}) : null
}

export function isDocumentReadingClick(event) {
  return !event.defaultPrevented && event.button === 0 &&
    !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

export function useDevDocumentReading() {
  const location = useLocation()
  const navigate = useNavigate()
  const { key, pathname, search, hash, state } = location
  const restored = currentEntry(key)?.[READING_ENTRY] ?? state?.documentReadingRestore
  const from = state?.documentReadingFrom

  const remember = useCallback((changes) => {
    const entry = currentEntry(key)
    if (!entry) return
    const saved = entry[READING_ENTRY] ?? state?.documentReadingRestore
    window.history.replaceState({ ...entry, [READING_ENTRY]: { ...saved, ...changes } }, '')
  }, [key, state?.documentReadingRestore])

  const open = useCallback((to, kind, changes, destinationSearch) => {
    remember(changes)
    const entry = currentEntry(key)
    navigate(to, {
      preventScrollReset: true,
      state: {
        ...(kind === 'directoryOverview' ? state : undefined),
        ...(destinationSearch ? { documentReadingRestore: { search: destinationSearch } } : undefined),
        documentReadingFrom: {
          kind,
          to: { pathname, search, hash },
          index: entry?.idx,
          saved: entry?.[READING_ENTRY],
        },
      },
    })
  }, [hash, key, navigate, pathname, remember, search, state])

  const goBack = () => {
    if (!from || ![DEV_DOCS_ROUTE, DEV_VISUALIZATION_ROUTE].includes(from.to?.pathname)) return
    const index = currentEntry(key)?.idx
    if (Number.isInteger(index) && Number.isInteger(from.index) && index > from.index) {
      navigate(from.index - index)
      return
    }
    navigate(from.to, {
      replace: true,
      preventScrollReset: true,
      state: { documentReadingRestore: from.saved },
    })
  }

  return { from, restored, remember, open, goBack }
}
