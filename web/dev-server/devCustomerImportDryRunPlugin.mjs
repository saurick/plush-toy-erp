import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { getCustomerPackage, listCustomerPackageKeys } from '../../config/customers/index.mjs'
import {
  DEV_CUSTOMER_CONFIG_OPERATION_TERMINAL_STATUSES,
  listDevCustomerConfigOperations,
  resolveDevCustomerConfigOperationStore,
} from '../../scripts/qa/dev-customer-config-operation-store.mjs'
import { EVIDENCE_WRITE_DENIED, isDevWorkbenchRequest, sendJson } from './devServerSecurity.mjs'

const API_PATH = '/__dev/api/customer-import/dry-run'
const CUSTOMER_CONFIG_API_PREFIX = '/__dev/api/customer-config'
const SESSION_API_PATH = `${CUSTOMER_CONFIG_API_PREFIX}/session`
const DRAFTS_API_PATH = `${CUSTOMER_CONFIG_API_PREFIX}/drafts`
const OPERATIONS_API_PATH = `${CUSTOMER_CONFIG_API_PREFIX}/operations`
const RELEASE_BATCHES_API_PATH = '/__dev/api/customer-config/release-batches'
const RELEASE_READINESS_API_PATH =
  '/__dev/api/customer-config/release-readiness'
const RELEASE_BATCH_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function normalizeCustomerKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
}

export async function listReleaseBatches(projectRoot, customerKey) {
  const releaseRoot = path.join(
    projectRoot,
    'deployments',
    customerKey,
    'evidence',
    'releases'
  )
  let entries = []
  try {
    entries = await readdir(releaseRoot, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  return entries
    .filter(
      (entry) => entry.isDirectory() && RELEASE_BATCH_PATTERN.test(entry.name)
    )
    .map((entry) => entry.name)
    .sort((left, right) => right.localeCompare(left))
}

function registeredCustomer(customerKey) {
  return (
    listCustomerPackageKeys().includes(customerKey) &&
    getCustomerPackage(customerKey) !== null
  )
}

function publicOperation(operation) {
  return {
    schemaVersion: operation.schemaVersion,
    id: operation.id,
    action: operation.action,
    customerKey: operation.customerKey,
    input: operation.input,
    status: operation.status,
    createdAt: operation.createdAt,
    updatedAt: operation.updatedAt,
    result: operation.result,
    events: operation.events,
    terminal: DEV_CUSTOMER_CONFIG_OPERATION_TERMINAL_STATUSES.includes(
      operation.status
    ),
  }
}

export function createDevCustomerConfigService({
  projectRoot = path.resolve(process.cwd(), '..'),
  operationStore,
  releaseBatchLister = listReleaseBatches,
} = {}) {
  const root = path.resolve(projectRoot)
  const store = operationStore || resolveDevCustomerConfigOperationStore(root)
  return {
    async releaseBatches(customerKey) {
      const normalized = normalizeCustomerKey(customerKey)
      if (!registeredCustomer(normalized)) {
        throw new Error('customer package is not registered')
      }
      return releaseBatchLister(root, normalized)
    },
    operations(customerKey) {
      const normalized = normalizeCustomerKey(customerKey)
      if (!registeredCustomer(normalized)) {
        throw new Error('customer package is not registered')
      }
      return listDevCustomerConfigOperations(store, {
        customerKey: normalized,
        limit: 50,
      }).map(publicOperation)
    },
  }
}

export function createDevCustomerConfigMiddleware({ service, ...options } = {}) {
  const customerConfigService = service || createDevCustomerConfigService(options)
  const retired = new Set([API_PATH, SESSION_API_PATH, DRAFTS_API_PATH, RELEASE_READINESS_API_PATH,
    `${CUSTOMER_CONFIG_API_PREFIX}/runtime-manifest`])
  return async (request, response, next) => {
    let requestURL
    try {
      requestURL = new URL(request.url || '/', 'http://localhost')
    } catch {
      return next()
    }
    const route = requestURL.pathname.replace(/\/$/u, '')
    if (retired.has(route) || ((route === CUSTOMER_CONFIG_API_PREFIX || route.startsWith(`${CUSTOMER_CONFIG_API_PREFIX}/`)) && !['GET', 'HEAD'].includes(request.method))) {
      return sendJson(response, 403, EVIDENCE_WRITE_DENIED)
    }
    if (![OPERATIONS_API_PATH, RELEASE_BATCHES_API_PATH].includes(requestURL.pathname)) return next()
    if (!isDevWorkbenchRequest(request)) return sendJson(response, 403, EVIDENCE_WRITE_DENIED)
    try {
      if (
        [...requestURL.searchParams.keys()].some(
          (key) => key !== 'customerKey'
        ) ||
        requestURL.searchParams.getAll('customerKey').length !== 1
      ) {
        throw new Error('query is invalid')
      }
      const customerKey = requestURL.searchParams.get('customerKey')
      const payload =
        requestURL.pathname === OPERATIONS_API_PATH
          ? {
              status: 'success',
              customerKey,
              operations: customerConfigService.operations(customerKey),
            }
          : {
              status: 'success',
              customerKey,
              batches:
                await customerConfigService.releaseBatches(customerKey),
            }
      sendJson(response, 200, payload)
    } catch (error) {
      const invalid = /invalid|registered|query/iu.test(error.message)
      sendJson(response, invalid ? 400 : 500, {
        status: 'failed',
        message: invalid ? '请求参数不符合固定客户配置工具合同' : '操作未完成；请刷新客户配置操作回执',
      })
    }
  }
}

export function createDevCustomerImportDryRunPlugin(options = {}) {
  return {
    name: 'plush-dev-customer-import-dry-run-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(createDevCustomerConfigMiddleware(options))
    },
  }
}
