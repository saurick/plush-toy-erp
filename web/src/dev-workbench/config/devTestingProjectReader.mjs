import { DEV_BUSINESS_CHAIN_AUDIT_ROUTE, DEV_TESTING_ROUTE } from './devRoutes.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'

export const DEV_TESTING_PROJECT_MAP_API = '/__dev/api/qa/testing/project-map'

export function readTestingProject(path, params, signal) {
  return requestWorkbenchJson(globalThis.fetch, `${path}${params?.size ? `?${params}` : ''}`, {
    method: 'GET', signal, exposeResponseMessage: true,
  })
}

// 测试地图只有定位到单个环节或具名规则时才就地展示证据。
export function testingDetailTarget(to) {
  const { pathname, searchParams } = new URL(to, 'https://workbench.invalid')
  const step = pathname === DEV_BUSINESS_CHAIN_AUDIT_ROUTE && searchParams.get('step')
  const rule = pathname === DEV_TESTING_ROUTE && searchParams.get('view') === 'coverage' &&
    searchParams.get('coverage') === 'rules' && searchParams.get('rule')
  return step || rule ? { view: step ? 'chains' : 'coverage', search: searchParams.toString() } : null
}
