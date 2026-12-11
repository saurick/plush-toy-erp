import { DEV_WORKSPACE_TOOLS } from './devWorkspaceTools.mjs'

const storageKey = 'plush.dev-workbench.recent'
const limit = 10
const views = new Map(DEV_WORKSPACE_TOOLS
  .filter(({ key }) => key !== 'overview')
  .flatMap((tool) => [...tool.views, ...tool.subviews].map((view) => [view.route + view.search, { tool, view }])))

function recentPosition(destination, search) {
  const position = views.get(destination)
  if (!position) return null
  const params = new URLSearchParams(search)
  const next = new URLSearchParams(position.view.search)
  if (position.tool.key === 'data-preparation' && next.get('view') === 'coverage') {
    const chain = params.get('planChain')
    if (chain && /^[a-z][a-z_]{1,79}$/u.test(chain)) next.set('planChain', chain)
  }
  if (position.tool.key === 'version-center') {
    const target = params.get('target')
    if (target && /^(?:demo|customer-test|production)-133$/u.test(target)) next.set('target', target)
  }
  return { ...position, destination: position.view.route + (next.size ? `?${next}` : '') }
}

function getEntries() {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]')
    return Array.isArray(raw) ? raw.filter((item) => views.has(item?.destination) && Number.isFinite(item.at)).slice(0, limit) : []
  } catch {
    return []
  }
}

export function recordDevWorkbenchVisit(resolved, search = '') {
  if (!resolved || resolved.tool.key === 'overview') return
  const destination = resolved.view.route + resolved.view.search
  const position = recentPosition(destination, search)
  if (!position) return
  const entries = getEntries()
  if (entries[0]?.destination === destination && entries[0]?.position === position.destination) return
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify([
      { destination, position: position.destination, at: Date.now() },
      ...entries.filter((item) => item.destination !== destination),
    ].slice(0, limit)))
  } catch {
    // Browsers without tab storage can still use the workbench.
  }
}

export function readDevWorkbenchRecent() {
  return getEntries().map((item) => ({
    at: item.at,
    ...recentPosition(item.destination, typeof item.position === 'string' ? item.position.split('?')[1] : ''),
  }))
}
