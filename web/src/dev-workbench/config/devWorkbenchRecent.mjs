import { DEV_WORKSPACE_TOOLS } from './devWorkspaceTools.mjs'

const storageKey = 'plush.dev-workbench.recent'
const limit = 10
const views = new Map(DEV_WORKSPACE_TOOLS
  .filter(({ key }) => key !== 'overview')
  .flatMap((tool) => tool.views.map((view) => [view.route + view.search, { tool, view }])))

function getEntries() {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]')
    return Array.isArray(raw) ? raw.filter((item) => views.has(item?.destination) && Number.isFinite(item.at)).slice(0, limit) : []
  } catch {
    return []
  }
}

export function recordDevWorkbenchVisit(resolved) {
  if (!resolved || resolved.tool.key === 'overview') return
  const destination = resolved.view.route + resolved.view.search
  if (!views.has(destination)) return
  const entries = getEntries()
  if (entries[0]?.destination === destination) return
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify([
      { destination, at: Date.now() },
      ...entries.filter((item) => item.destination !== destination),
    ].slice(0, limit)))
  } catch {
    // Browsers without tab storage can still use the workbench.
  }
}

export function readDevWorkbenchRecent() {
  return getEntries().map((item) => ({ ...item, ...views.get(item.destination) }))
}
