import { useEffect, useState } from 'react'
import { emptyBusinessChainDraft, parseBusinessChainDraft } from '../../config/devBusinessChainDesign.mjs'
import { showBusinessChainWhole, arrangeAutomaticBusinessChainMap, arrangeBusinessChainMap } from '../../config/devBusinessChainMap.mjs'
import { DEFAULT_BUSINESS_CHAIN_LAYOUT } from '../../config/devBusinessChainReading.mjs'

export const CHAIN_EXPLORER_READING_KEY = 'plush-workbench:business-chain-design:reading'

function createBusinessChainReading(library, range) {
  const mode = range === 'all' ? 'overview' : 'all'
  const draft = { ...emptyBusinessChainDraft(), presentation: { mode, highlightedRoles: [] } }
  return arrangeBusinessChainMap(showBusinessChainWhole(draft, library, range), library, mode)
}

export function useBusinessChainReading(library, range = 'all') {
  const state = useState(() => {
    if (range === 'all') {
      try {
        const saved = window.sessionStorage.getItem(CHAIN_EXPLORER_READING_KEY)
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
    return createBusinessChainReading(library, range)
  })
  const [draft] = state
  useEffect(() => {
    try {
      window.sessionStorage.setItem(CHAIN_EXPLORER_READING_KEY, JSON.stringify(draft))
    } catch {
      // Tab storage is optional for browsing. The open page keeps its current position.
    }
  }, [draft])
  return state
}
