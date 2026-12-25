const views = ['inventory', 'architecture', 'changes', 'guide', 'evidence']

export const sequenceLabels = { all: '全部', business: '业务时序', call: '调用时序', missing: '暂无时序' }

export const integrationDetailViews = [
  ['request', '请求参数'],
  ['response', '返回结果'],
  ['governance', '调用与权限'],
  ['sequence', '操作时序'],
]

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
  // 旧目录和文档分享的调用关系地址仍指向合并后的资料。
  const detail = value('detail') === 'relations' ? 'governance' : value('detail')
  const section = value('section')
  return {
    view: resolveIntegrationView(params),
    domain: value('domain'),
    timing: Object.hasOwn(sequenceLabels, value('timing')) ? value('timing') : 'all',
    q: value('q'),
    rpc: value('rpc'),
    detail: integrationDetailViews.some(([key]) => key === detail) ? detail : 'request',
    section: ['access', 'permissions', 'contract', 'evidence', 'example'].includes(section) ? section : '',
    format: value('format') === 'curl' ? 'curl' : 'json',
    page: /^[1-9]\d{0,5}$/u.test(rawPage) ? Number(rawPage) : 1,
    node: value('node'),
  }
}
