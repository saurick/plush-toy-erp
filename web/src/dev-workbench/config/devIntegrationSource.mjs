import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { buildIntegrationDomainSelectOptions } from './devCatalogSelectOptions.mjs'
import { buildIntegrationEntries, readIntegrationBoundary, readIntegrationScenarios } from './devIntegration.mjs'

// 共享同一版本的文档和解析结果。失败只淘汰对应请求，后续刷新可以重新读取。
export function createIntegrationSource(loadDocument, loadInspection) {
  let documentPromise
  let catalogPromise
  function document() {
    documentPromise ??= Promise.resolve().then(loadDocument).then((source) => ({
      source,
      scenarios: readIntegrationScenarios(source),
      integrationBoundary: readIntegrationBoundary(source),
    })).catch((error) => {
      documentPromise = undefined
      throw error
    })
    return documentPromise
  }
  function catalog() {
    catalogPromise ??= Promise.all([document(), loadInspection()]).then(([data, inspection]) => {
      const entries = buildIntegrationEntries(RpcMethod, data.source, inspection)
      return {
        entries,
        methodContracts: new Map(entries.map((entry) => [entry.key, entry.contract])),
        integrationBoundary: data.integrationBoundary,
        scenarios: data.scenarios,
        domainOptions: buildIntegrationDomainSelectOptions(entries),
      }
    }).catch((error) => {
      catalogPromise = undefined
      throw error
    })
    return catalogPromise
  }
  return { document, catalog }
}

export const integrationSource = createIntegrationSource(
  async () => (await import('../../../../server/docs/api.md?dev-doc-meta')).default.loadSource(),
  async () => (await import('./rpcInspection.generated.mjs')).RpcInspection
)
