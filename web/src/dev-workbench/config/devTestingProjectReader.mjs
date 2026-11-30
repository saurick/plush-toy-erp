import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'

export const DEV_TESTING_PROJECT_MAP_API = '/__dev/api/qa/testing/project-map'

export function readTestingProject(path, params, signal) {
  return requestWorkbenchJson(globalThis.fetch, `${path}${params?.size ? `?${params}` : ''}`, {
    method: 'GET', signal, exposeResponseMessage: true,
  })
}
