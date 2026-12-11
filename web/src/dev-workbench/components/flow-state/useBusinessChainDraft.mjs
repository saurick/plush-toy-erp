import { useCallback, useEffect, useRef, useState } from 'react'
import { emptyBusinessChainDraft, parseBusinessChainDraft } from '../../config/devBusinessChainDesign.mjs'
import { showBusinessChainWhole, arrangeAutomaticBusinessChainMap, arrangeBusinessChainMap } from '../../config/devBusinessChainMap.mjs'
import { DEFAULT_BUSINESS_CHAIN_LAYOUT } from '../../config/devBusinessChainReading.mjs'

export const CHAIN_DESIGN_WORKING_KEY = 'plush-workbench:business-chain-design:working'
export const CHAIN_EXPLORER_READING_KEY = 'plush-workbench:business-chain-design:reading'

const equal = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

function blankDraft() {
  return {
    ...emptyBusinessChainDraft(),
    presentation: { mode: 'mainline', highlightedRoles: [], layout: DEFAULT_BUSINESS_CHAIN_LAYOUT, layers: ['mainline'] },
  }
}

export function createBusinessChainReadingDraft(library, range = 'all') {
  if (!range) return blankDraft()
  const mode = range === 'all' ? 'overview' : 'all'
  const draft = { ...emptyBusinessChainDraft(), presentation: { mode, highlightedRoles: [] } }
  return arrangeBusinessChainMap(showBusinessChainWhole(draft, library, range), library, mode)
}

export function useBusinessChainReadingDraft(library, range = 'all', storageKey = CHAIN_EXPLORER_READING_KEY) {
  const state = useState(() => {
    if (range === 'all') {
      try {
        const saved = window.sessionStorage.getItem(storageKey)
        if (saved !== null) {
          const draft = parseBusinessChainDraft(saved, library)
          if (!draft.map?.focusPositions || draft.presentation?.layout) return draft
          const next = arrangeAutomaticBusinessChainMap(draft, library, 'all')
          return {
            ...next,
            presentation: { mode: 'mainline', highlightedRoles: [], ...next.presentation, layout: DEFAULT_BUSINESS_CHAIN_LAYOUT },
          }
        }
      } catch {
        // A stale reading position can be rebuilt from the current catalog.
      }
    }
    return createBusinessChainReadingDraft(library, range)
  })
  const [draft] = state
  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(draft))
    } catch {
      // Tab storage is optional for browsing. The open page keeps its current position.
    }
  }, [draft, storageKey])
  return state
}

function draftState(draft = blankDraft(), id = 1) {
  return {
    id,
    draft,
    past: [],
    future: [],
    issue: '',
    persisted: false,
    restoreFailed: false,
    sessionOnly: false,
    retryRecent: false,
  }
}

const activeDraft = (workspace) => workspace.tabs.find(({ id }) => id === workspace.activeId)
const replaceDraft = (workspace, draft) => ({
  ...workspace,
  tabs: workspace.tabs.map((tab) => tab.id === draft.id ? draft : tab),
})
const singleDraft = (draft = draftState()) => ({ tabs: [draft], activeId: draft.id })

function unreadableDraft(id, raw) {
  return {
    ...draftState(undefined, id),
    restoreFailed: true,
    raw,
    issue: '上次草稿无法读取，浏览器仍保留原记录。可新建空白视图重新开始。',
  }
}

function restoreDraft(library, saved, id = 1) {
  if (saved && Object.hasOwn(saved, 'unreadable')) return unreadableDraft(id, saved.unreadable)
  try {
    // Earlier working records stored the draft directly.
    const draft = parseBusinessChainDraft(JSON.stringify(Array.isArray(saved?.nodes) ? saved : saved?.draft), library)
    return { ...draftState(draft, id), sessionOnly: saved.sessionOnly === true }
  } catch {
    return unreadableDraft(id, saved)
  }
}

function readSession(library, raw) {
  try {
    const saved = JSON.parse(raw)
    if (saved?.otherDrafts === undefined) return singleDraft(restoreDraft(library, saved))
    const ids = [saved.activeId, ...saved.otherDrafts.map(({ id }) => id)]
    if (ids.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) {
      throw new Error('Invalid exploration draft tabs')
    }
    const tabs = [
      restoreDraft(library, saved, saved.activeId),
      ...saved.otherDrafts.map((tab) => restoreDraft(library, tab, tab.id)),
    ].sort((left, right) => left.id - right.id)
    return { tabs, activeId: saved.activeId }
  } catch {
    return singleDraft(unreadableDraft(1, raw))
  }
}

function storedDraft(tab) {
  if (tab.restoreFailed) return { unreadable: tab.raw }
  return tab.sessionOnly ? { draft: tab.draft, sessionOnly: true } : { draft: tab.draft }
}

function persistWorking(workspace, remember) {
  let previous
  let sessionWritten = false
  try {
    const active = activeDraft(workspace)
    const otherDrafts = workspace.tabs.filter(({ id }) => id !== workspace.activeId)
      .map((tab) => ({ id: tab.id, ...storedDraft(tab) }))
    const record = {
      ...storedDraft(active),
      ...(otherDrafts.length || active.id !== 1 ? { activeId: active.id, otherDrafts } : {}),
    }
    previous = window.sessionStorage.getItem(CHAIN_DESIGN_WORKING_KEY)
    window.sessionStorage.setItem(CHAIN_DESIGN_WORKING_KEY, JSON.stringify(record))
    sessionWritten = true
    if (remember) window.localStorage.setItem(CHAIN_DESIGN_WORKING_KEY, JSON.stringify({ draft: active.draft }))
    return ''
  } catch {
    // A failed durable write must not leave a replacement view in this tab's cache.
    if (sessionWritten) {
      try {
        if (previous === null) window.sessionStorage.removeItem(CHAIN_DESIGN_WORKING_KEY)
        else window.sessionStorage.setItem(CHAIN_DESIGN_WORKING_KEY, previous)
      } catch { return '自动保留失败，标签页暂存也无法恢复；当前内容仍在页面，请保持打开并重试。' }
    }
    return '自动保留失败，当前内容仍在页面；请保持打开并重试。'
  }
}

export default function useBusinessChainDraft(library) {
  const [state, setState] = useState(singleDraft)
  const current = useRef(state)
  const opened = useRef(false)
  const publish = useCallback((workspace, remember = false) => {
    const tab = activeDraft(workspace)
    const updateRecent = remember && !tab.restoreFailed && (!tab.sessionOnly || tab.draft.nodes.length > 0)
    const candidate = { ...tab, sessionOnly: tab.sessionOnly && !updateRecent }
    const issue = persistWorking(replaceDraft(workspace, candidate), updateRecent)
    const retryRecent = updateRecent ? Boolean(issue) : tab.retryRecent
    const next = replaceDraft(workspace, {
      ...candidate,
      sessionOnly: issue ? tab.sessionOnly : candidate.sessionOnly,
      issue: issue || (tab.restoreFailed || retryRecent ? tab.issue : ''),
      persisted: !issue,
      retryRecent,
    })
    current.current = next
    setState(next)
  }, [])
  const open = useCallback((readingDraft) => {
    if (opened.current) return current.current.activeId
    opened.current = true
    try {
      const session = window.sessionStorage.getItem(CHAIN_DESIGN_WORKING_KEY)
      if (session !== null) {
        publish(readSession(library, session))
        return current.current.activeId
      }
      const recent = window.localStorage.getItem(CHAIN_DESIGN_WORKING_KEY)
      const tab = recent === null ? draftState(readingDraft) : activeDraft(readSession(library, recent))
      publish(singleDraft(tab), true)
    } catch {
      publish(singleDraft(unreadableDraft(1, null)))
    }
    return current.current.activeId
  }, [library, publish])
  const update = (updater) => {
    const workspace = current.current
    const tab = activeDraft(workspace)
    const next = updater(tab)
    if (next !== tab) publish(replaceDraft(workspace, next), true)
  }
  const change = (next) => update((tab) => {
    const draft = typeof next === 'function' ? next(tab.draft) : next
    if (equal(draft, tab.draft)) return tab
    return { ...tab, draft, past: [...tab.past.slice(-39), tab.draft], future: [] }
  })
  const changePresentation = (patch) => update((tab) => {
    const apply = (snapshot) => ({
      ...snapshot,
      presentation: { mode: 'mainline', highlightedRoles: [], ...snapshot.presentation, ...patch },
    })
    const draft = apply(tab.draft)
    if (equal(tab.draft.presentation, draft.presentation)) return tab
    // Keep the current reading preference without replacing other settings in edit history.
    return { ...tab, draft, past: tab.past.map(apply), future: tab.future.map(apply) }
  })
  const undo = () => update((tab) => tab.past.length
    ? { ...tab, draft: tab.past.at(-1), past: tab.past.slice(0, -1), future: [...tab.future, tab.draft] }
    : tab)
  const redo = () => update((tab) => tab.future.length
    ? { ...tab, draft: tab.future.at(-1), past: [...tab.past.slice(-39), tab.draft], future: tab.future.slice(0, -1) }
    : tab)
  const openBlank = useCallback(() => {
    let drafts = []
    if (opened.current) {
      drafts = current.current.tabs
    } else {
      try {
        const session = window.sessionStorage.getItem(CHAIN_DESIGN_WORKING_KEY)
        if (session !== null) drafts = readSession(library, session).tabs
      } catch {
        // The explicit blank entry can still open before its tab is saved.
      }
      opened.current = true
    }
    const id = (drafts.at(-1)?.id ?? 0) + 1
    publish({ activeId: id, tabs: [...drafts, { ...draftState(undefined, id), sessionOnly: true }] })
    return id
  }, [library, publish])
  const selectDraft = (id) => {
    const workspace = current.current
    if (workspace.activeId !== id && workspace.tabs.some((tab) => tab.id === id)) publish({ ...workspace, activeId: id })
  }
  const closeDraft = () => {
    const workspace = current.current
    if (workspace.tabs.length === 1) return workspace.activeId
    const index = workspace.tabs.findIndex(({ id }) => id === workspace.activeId)
    const tabs = workspace.tabs.filter(({ id }) => id !== workspace.activeId)
    const activeId = tabs[Math.max(0, index - 1)].id
    publish({ tabs, activeId })
    return activeId
  }
  return {
    ...activeDraft(state),
    activeId: state.activeId,
    tabs: state.tabs,
    open,
    change,
    changePresentation,
    undo,
    redo,
    openBlank,
    selectDraft,
    closeDraft,
    retryPersistence: () => publish(current.current, activeDraft(current.current).retryRecent),
  }
}
