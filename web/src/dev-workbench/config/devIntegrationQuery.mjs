const views = ['inventory', 'architecture', 'changes', 'guide', 'evidence']

function queryValue(params, key) {
  return params.getAll(key).length === 1 ? params.get(key) : ''
}

function resolveIntegrationView(params) {
  const view = queryValue(params, 'view')
  if (views.includes(view)) return view
  return queryValue(params, 'node') ? 'guide' : 'inventory'
}

export function resolveIntegrationWorkspaceView(params) {
  const view = resolveIntegrationView(params)
  if (view === 'changes') return 'inventory'
  return view === 'evidence' ? 'guide' : view
}

export function integrationViewSearch(search, workspaceView) {
  const params = new URLSearchParams(search)
  const currentView = resolveIntegrationView(params)
  const resumeEvidence = currentView === 'evidence' ||
    (currentView !== 'guide' && queryValue(params, 'access') === 'evidence')
  const view = workspaceView === 'guide' && resumeEvidence ? 'evidence' : workspaceView
  params.delete('view')
  params.delete('access')
  if (view !== 'inventory' || resolveIntegrationView(params) !== view) params.set('view', view)
  // Keep the evidence selection on peer URLs for links and history to restore.
  if (workspaceView !== 'guide' && resumeEvidence) params.set('access', 'evidence')
  return params.size ? `?${params}` : ''
}

export function parseIntegrationSearch(search) {
  const params = new URLSearchParams(search)
  const value = (key) => queryValue(params, key)
  const rawPage = value('page')
  const detail = value('detail')
  const section = value('section')
  return {
    view: resolveIntegrationView(params),
    domain: value('domain'),
    q: value('q'),
    rpc: value('rpc'),
    detail: ['request', 'response', 'governance'].includes(detail) ? detail : 'request',
    section: ['access', 'permissions', 'contract', 'evidence'].includes(section) ? section : '',
    format: value('format') === 'curl' ? 'curl' : 'json',
    example: value('example'),
    page: /^[1-9]\d{0,5}$/u.test(rawPage) ? Number(rawPage) : 1,
    node: value('node'),
  }
}
