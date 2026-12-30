import { Remarkable } from 'remarkable'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'
import { buildDevDocsLocation, resolveDevDocsMarkdownHref } from '../pages/devDocsNavigation.mjs'
import { readVisualizationRows } from './devVisualization.mjs'

export const INTEGRATION_API_DOCUMENT = 'server/docs/api.md'
export const INTEGRATION_GUIDE_DOCUMENT =
  'docs/engineering/跨层公共契约与生成规范.md'
export const INTEGRATION_EVIDENCE_API =
  '/__dev/api/qa/quality-gates/integration-evidence'

const sectionCache = new Map()

function parsedDocument(source) {
  if (sectionCache.has(source)) return sectionCache.get(source)
  const tokens = new Remarkable().parse(source, {})
  const headings = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6])
  const lines = source.split(/\r?\n/u)
  const ends = new Map()
  const following = []
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index]
    if (token.type !== 'heading_open') continue
    while (following.length && tokens[following.at(-1)].hLevel > token.hLevel) following.pop()
    ends.set(index, following.at(-1) ?? tokens.length)
    following.push(index)
  }
  const generatedStart = lines.indexOf('<!-- BEGIN GENERATED RPC FIELD CONTRACTS -->')
  const generatedEnd = lines.indexOf('<!-- END GENERATED RPC FIELD CONTRACTS -->')
  let headingIndex = 0
  const sections = tokens.flatMap((token, index) => {
    if (token.type !== 'heading_open') return []
    const nextIndex = ends.get(index)
    const end = nextIndex === tokens.length ? lines.length : tokens[nextIndex].lines[0]
    const heading = headings[headingIndex++]
    return [{
      heading,
      level: token.hLevel,
      names: codes(tokens[index + 1]),
      start: token.lines[0],
      generated: generatedStart >= 0 && token.lines[0] > generatedStart && token.lines[0] < generatedEnd,
      end,
      bodyStart: token.lines[1],
      bodyLines: lines.slice(token.lines[1], end),
      source: lines.slice(token.lines[1], end).join('\n').trim(),
      tokens: tokens.slice(index + 1, nextIndex),
    }]
  })
  if (sectionCache.size >= 2) sectionCache.delete(sectionCache.keys().next().value)
  const parsed = { sections, tokens, headings }
  sectionCache.set(source, parsed)
  return parsed
}

function integrationTestReferences(tokens) {
  return [...new Set(tokens.flatMap((token) => (token.children || [])
    .filter((child) => child.type === 'link_open')
    .flatMap((child) => {
      try {
        const url = new URL(child.href, `https://source.local/${INTEGRATION_API_DOCUMENT}`)
        return url.origin === 'https://source.local' && !url.search && !url.hash &&
          /^\/server\/internal\/.+_test\.go$/u.test(url.pathname) ? [url.pathname.slice(1)] : []
      } catch { return [] }
    })))]
}

function callSection(section, validate) {
  if (!section) return null
  const fences = section.tokens.filter(
    (token) => token.type === 'fence' && token.params.trim() === 'json'
  )
  const tables = section.tokens.filter((token) => token.type === 'table_open')
  // Remarkable's table tokenizer splits escaped pipes as column boundaries.
  // Keep source cell boundaries so unions and parser expressions retain meaning.
  const fieldTables = tables.flatMap((table) => {
    const rows = section.bodyLines.slice(
    table.lines[0] - section.bodyStart, table.lines[1] - section.bodyStart
  ).filter((_, index) => index !== 1).map((line) => line.trim()
    .replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u)
    .map((cell) => cell.trim().replaceAll('\\|', '|').replaceAll('&#124;', '|')))
    const header = rows[0] || []
    return /字段$/u.test(header[0] || '') && header[1] === '类型' &&
    (header.length === 3 || (header[2] === '必填条件' && header.length === 4))
      ? [{ table, header, rows: rows.slice(1) }]
      : []
  })
  const hasFields = fieldTables.length > 0
  let example
  try {
    example = fences.length === 1 ? JSON.parse(fences[0].content) : null
  } catch {
    example = null
  }
  const source = section.bodyLines.filter((line, index) =>
    fences.every((token) => {
      const position = section.bodyStart + index
      return position < token.lines[0] || position >= token.lines[1]
    })
  ).join('\n').trim()
  return {
    source,
    fields: hasFields ? fieldTables.flatMap(({ header, rows }) => rows.map((cells) => ({
      name: cells[0].replace(/^`([^`]+)`$/u, '$1'),
      type: cells[1],
      required: header.length === 4 ? cells[2] : '',
      description: cells[header.length - 1],
    }))) : null,
    fieldHeader: hasFields ? fieldTables[0].header[0] : '',
    notesSource: hasFields ? section.bodyLines.filter((line, index) => {
      const position = section.bodyStart + index
      // 表头分组由字段路径表达，只移除生成器紧贴字段表的组名，保留独立说明。
      if (/^\*\*(?:顶层字段|`[^`]+`)(?:（续）)?\*\*$/u.test(line) &&
        fieldTables.some(({ table }) => table.lines[0] === position + 2)) return false
      return fieldTables.every(({ table }) => position < table.lines[0] || position >= table.lines[1]) &&
        fences.every((token) => position < token.lines[0] || position >= token.lines[1])
    }).join('\n').trim() : source,
    example: validate(example) ? example : null,
    invalidExample: fences.length > 0 && !validate(example),
  }
}

// 只缩短已有父项的显示名。复制、折叠和定位始终按完整路径，缺少父项时不补造节点。
export function integrationFieldRows(fields, response) {
  const paths = new Set(fields.map((field) => field.name))
  const parents = new Set()
  const rows = fields.map((field) => {
    const ancestors = []
    let path = field.name
    while (response && (path.includes('.') || path.endsWith('[]'))) {
      path = path.endsWith('[]') ? path.slice(0, -2) : path.slice(0, path.lastIndexOf('.'))
      if (paths.has(path)) ancestors.push(path)
    }
    const parent = ancestors[0]
    if (parent) parents.add(parent)
    const relative = parent ? field.name.slice(parent.length).replace(/^\./u, '') : field.name
    return { field, ancestors, label: relative === '[]' ? '[] 数组项' : relative }
  })
  return rows.map((row) => ({ ...row, branch: parents.has(row.field.name) }))
}

export function readIntegrationNames(source, rpcMethods) {
  const result = new Map()
  let domain = ''
  let row = null
  let namesTable = false
  for (const token of parsedDocument(source).tokens) {
    if (token.type === 'heading_open' && token.hLevel <= 3) domain = ''
    if (token.type === 'inline' && !row) {
      domain = codes(token).find((name) => Object.hasOwn(rpcMethods, name)) || domain
    }
    if (token.type === 'table_open') namesTable = false
    if (token.type === 'tr_open') row = []
    if (row && token.type === 'inline') row.push(token)
    if (token.type === 'tr_close' && row) {
      if (row.map((cell) => cell.content).join('|') === '方法|中文名称|用途') namesTable = true
      else if (domain && namesTable) {
        const method = codes(row[0])[0]
        if (!Object.values(rpcMethods[domain]).includes(method) || row.length !== 3 || !row[1].content.trim() || !row[2].content.trim()) {
          throw new Error('接口名称或用途与实际分发不一致')
        }
        const key = `${domain}.${method}`
        if (result.has(key)) throw new Error('接口名称重复登记')
        result.set(key, { label: row[1].content, description: row[2].content })
      }
      row = null
    }
    if (token.type === 'table_close') namesTable = false
  }
  return result
}

export function readIntegrationCallDetails(source, rpcMethods) {
  const { sections } = parsedDocument(source)
  const result = new Map()
  for (const section of sections) {
    if (section.level !== 4) continue
    const key = section.names.find((name) => {
      const [domain, method, extra] = name.split('.')
      return !extra && Object.hasOwn(rpcMethods, domain) &&
        Object.values(rpcMethods[domain]).includes(method)
    })
    if (!key) continue
    const child = (title) => sections.find(
      (item) => item.level === 5 && item.start > section.start &&
        item.end <= section.end && item.heading.title === title
    )
    const method = key.split('.')[1]
    const request = callSection(child('请求参数'), (value) =>
      value?.jsonrpc === '2.0' && value.method === method &&
      typeof value.id === 'string' && value.params !== null &&
      typeof value.params === 'object' && !Array.isArray(value.params)
    )
    const response = callSection(child('返回结果'), (value) =>
      value?.jsonrpc === '2.0' && typeof value.id === 'string' &&
      Number.isInteger(value.result?.code) &&
      (value.result.message === undefined || typeof value.result.message === 'string') &&
      (value.result.data === undefined || value.result.data === null ||
        (typeof value.result.data === 'object' && !Array.isArray(value.result.data)))
    )
    if (request || response) {
      if (result.has(key)) throw new Error('方法调用合同重复登记')
      result.set(key, {
        heading: section.heading,
        generated: section.generated,
        label: section.heading.title.replace(key, '').trim(),
        request,
        response,
        references: integrationTestReferences(section.tokens),
      })
    }
  }
  return result
}

export function readIntegrationBoundary(source) {
  const section = parsedDocument(source).sections.find(
    (item) => item.level === 2 &&
      item.heading.title === '代表性接口合同与系统接入边界'
  )
  return section?.source.split(/\n\s*\n/u)[0] || ''
}

export function integrationEndpoint(domain, transport) {
  return transport.path.replace('{url}', domain)
}

export function buildIntegrationCurl(entry, transport) {
  const example = entry.contract?.documentation?.request?.example
  if (!example) return ''
  const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`
  return [
    `curl --request ${transport.method}`,
    quote(`<服务地址>${integrationEndpoint(entry.domain, transport)}`),
    `--header ${quote('Content-Type: application/json')}`,
    `--header ${quote('Authorization: Bearer <访问令牌>')}`,
    `--data-raw ${quote(JSON.stringify(example))}`,
  ].join(' ')
}

export function readIntegrationGuide(source) {
  const steps = []
  const remaining = new Set(['contract', 'input', 'submit', 'readback', 'evidence', 'docs'])
  for (const row of readVisualizationRows(source, '接入核对步骤 / Integration Checklist')) {
    const [link, scope, materials, done] = row
    const match = /^<a id="check-([a-z]+)"><\/a>\[([^\]]+)\]\(([^)]+)\)$/u.exec(link)
    if (!match || row.length !== 4 || !scope || !materials || !done || !remaining.delete(match[1])) return null
    const target = resolveDevDocsMarkdownHref(match[3], INTEGRATION_GUIDE_DOCUMENT)
    if (!target?.headingId) return null
    steps.push({ key: match[1], title: match[2], scope, materials, done, target })
  }
  return remaining.size ? null : steps
}

// Scenario identities and method associations are read from the formal API
// table; this projection owns no independent scenario catalogue.
export function readIntegrationScenarios(source) {
  const { tokens } = parsedDocument(source)
  const scenarios = []
  let active = false
  let row = null
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token.type === 'heading_open' && token.hLevel <= 2) {
      active = tokens[index + 1]?.content === '模拟消费者与接入验证'
    }
    if (!active) continue
    if (token.type === 'tr_open') row = []
    if (row && token.type === 'inline') row.push(token)
    if (token.type !== 'tr_close' || !row) continue
    const test = codes(row[3]).find((value) =>
      /^TestSourceDocumentPostgresIntegration\w+$/u.test(value)
    )
    if (test) {
      const methods = codes(row[1]).flatMap((value) => {
        let domain = ''
        return value.split(/\s*\/\s*/u).flatMap((part) => {
          const pieces = part.split('.')
          if (pieces.length === 2) {
            const [qualifiedDomain] = pieces
            domain = qualifiedDomain
            return [part]
          }
          return domain && pieces.length === 1 ? [`${domain}.${part}`] : []
        })
      })
      if (scenarios.some((item) => item.test === test)) {
        throw new Error('模拟场景重复登记')
      }
      scenarios.push({
        test,
        label: row[0].content,
        methods: [...new Set(methods)],
      })
    }
    row = null
  }
  return scenarios
}

export async function readIntegrationEvidence({
  signal,
  fetchImpl = globalThis.fetch,
} = {}) {
  const response = await fetchImpl(INTEGRATION_EVIDENCE_API, {
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error('场景运行证据读取失败')
  const value = await response.json()
  if (
    value?.kind !== 'plush.integration-evidence' ||
    typeof value.current !== 'boolean' ||
    !Array.isArray(value.scenarios) ||
    value.scenarios.length > 50 ||
    (value.current && !value.run) ||
    (value.run &&
      (!['passed', 'failed'].includes(value.run.status) ||
        typeof value.run.cleanupComplete !== 'boolean' ||
        !/^output\/dev-workbench\/database\/ci-[a-z0-9_-]+\.json$/u.test(
          value.run.receipt || ''
        ) ||
        (value.run.repository &&
          (!/^[a-f0-9]{40,64}$/u.test(value.run.repository.commit || '') ||
            !/^[a-f0-9]{64}$/u.test(
              value.run.repository.fingerprint || ''
            ))))) ||
    value.scenarios.some(
      (row) =>
        !/^TestSourceDocumentPostgresIntegration\w+$/u.test(row.test || '') ||
        typeof row.label !== 'string' ||
        row.label.length > 200 ||
        !Array.isArray(row.methods) ||
        row.methods.some(
          (method) => !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/u.test(method)
        ) ||
        !['passed', 'failed', 'skipped', 'missing'].includes(row.status)
    )
  ) {
    throw new Error('场景运行证据不完整')
  }
  return value
}

const codes = (token) =>
  (token?.children || [])
    .filter((child) => child.type === 'code')
    .map((child) => child.content)

// References come from the existing API document. A method mention is only a
// chapter reference; only an explicit domain/method table row is a detail contract.
export function readIntegrationContracts(source, rpcMethods) {
  const { tokens, headings } = parsedDocument(source)
  const result = new Map()
  let headingIndex = 0
  let heading = null
  let domain = ''
  let row = null
  let namesTable = false
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token.type === 'heading_open') {
      heading = headings[headingIndex++]
      if (token.hLevel <= 3) domain = ''
      const names = codes(tokens[index + 1])
      domain = names.find((name) => Object.hasOwn(rpcMethods, name)) || domain
      for (const name of names) {
        const [qualifiedDomain, method, extra] = name.split('.')
        if (
          !extra &&
          !result.has(name) &&
          Object.values(rpcMethods[qualifiedDomain] || {}).includes(method)
        ) {
          result.set(name, { kind: 'chapter', heading, references: [] })
        }
      }
    }
    if (token.type === 'table_open') namesTable = false
    if (token.type === 'tr_open') row = []
    if (row && token.type === 'inline') row.push(token)
    if (token.type === 'tr_close' && row) {
      if (row.map((cell) => cell.content).join('|') === '方法|中文名称|用途') namesTable = true
      const identity = codes(row[0])
        .map((value) => value.split('/').map((part) => part.trim()))
        .find((parts) => parts.length === 2)
      if (
        identity &&
        Object.values(rpcMethods[identity[0]] || {}).includes(identity[1]) &&
        row.length >= 4
      ) {
        const references = row.flatMap((cell) =>
          (cell.children || [])
            .filter((child) => child.type === 'link_open')
            .flatMap((child) => {
              try {
                const url = new URL(
                  child.href,
                  `https://source.local/${INTEGRATION_API_DOCUMENT}`
                )
                return url.origin === 'https://source.local' &&
                  !url.search &&
                  !url.hash &&
                  /^\/server\/internal\/.+_test\.go$/u.test(url.pathname)
                  ? [url.pathname.slice(1)]
                  : []
              } catch {
                return []
              }
            })
        )
        result.set(identity.join('.'), {
          kind: 'detail',
          heading,
          fields: row[1].content,
          authorization: row[2].content,
          retry: row[3].content,
          references: [...new Set(references)],
        })
      }
      row = null
    }
    if (token.type === 'table_close') namesTable = false
    if (token.type === 'inline' && domain && !namesTable) {
      for (const method of codes(token)) {
        const key = `${domain}.${method}`
        if (
          !result.has(key) &&
          Object.values(rpcMethods[domain]).includes(method)
        ) {
          result.set(key, { kind: 'chapter', heading, references: [] })
        }
      }
    }
  }
  for (const [key, documentation] of readIntegrationCallDetails(source, rpcMethods)) {
    const contract = result.get(key) || {
      kind: 'chapter', heading: documentation.heading, references: [],
    }
    result.set(key, { ...contract, references: [...new Set([...contract.references, ...documentation.references])], documentation })
  }
  return result
}

// 目录描述入口条件，不代替服务端授权。公开集合与分发器 isPublic 做逐项对照。
const publicAuth = new Set([
  RpcMethod.auth.CAPABILITIES, RpcMethod.auth.ADMIN_LOGIN, RpcMethod.auth.PARTNER_LOGIN,
  RpcMethod.auth.SEND_SMS_CODE, RpcMethod.auth.SMS_LOGIN, RpcMethod.auth.LOGOUT,
])
const personalAdmin = new Set([
  RpcMethod.admin.ME, RpcMethod.admin.LIST_MY_SESSIONS, RpcMethod.admin.REVOKE_OTHER_SESSIONS,
  RpcMethod.admin.CHANGE_PASSWORD, RpcMethod.admin.LEGAL_NOTICE_STATUS,
  RpcMethod.admin.ACKNOWLEDGE_LEGAL_NOTICE, RpcMethod.admin.SET_ERP_APPEARANCE,
  RpcMethod.admin.SET_ERP_COLUMN_ORDER,
])

export function integrationAccessLabel({ domain, method, inspection }) {
  if (!inspection?.entry) return '未登记'
  const checks = inspection.sequence?.checks || []
  if (domain === 'system' && [RpcMethod.system.PING, RpcMethod.system.VERSION].includes(method)) return '公开系统入口'
  if (domain === 'auth' && publicAuth.has(method)) return '公开认证入口'
  if (domain === 'partner') {
    if (method === RpcMethod.partner.ME) return '合作方登录会话'
    return checks.includes('requirePartnerOrderModule') ? '合作方订单权限' : '未登记'
  }
  if (checks.some((check) => check.includes('Permission') ||
      check === 'requireEffectiveWorkflowWorkbenchRead' || check === 'requireEffectiveWorkflowWorkbenchRole')) return '需岗位授权'
  if (domain === 'auth' && method === RpcMethod.auth.ME) return '员工登录会话'
  if (domain === 'auth' && checks.includes('requireLogin')) return '登录会话可用'
  if (!checks.includes('requireAdmin')) return '未登记'
  if ((domain === 'admin' && personalAdmin.has(method)) ||
      (domain === 'customer_config' && method === RpcMethod.customer_config.GET_EFFECTIVE_SESSION)) {
    return '登录会话可用'
  }
  return '按业务对象核权'
}

// 读取导出数据属于查询，独立登记导出审计会追加记录。
function integrationOperation(method) {
  if (method === RpcMethod.masterdata.SUGGEST_BUSINESS_NUMBER) return '查询'
  if (method === RpcMethod.admin.RECORD_LIST_EXPORT) return '写入'
  if (/^(?:get|list|export|download|check|preview|validate|explain)(?:_|$)/u.test(method) ||
      ['audit_logs', 'me', 'effective_role_access', 'legal_notice_status', 'rbac_options',
        'ping', 'version', 'capabilities', 'metadata'].includes(method)) return '查询'
  if (/^(?:acknowledge|change|create|reset|revoke|set|clear|upload|withdraw|report|send|activate|archive|copy|save|apply|execute|publish|recover|resume|rollback|start|rebuild|cancel|post|delete|disable|update|allocate|confirm|release|reverse|settle|ship|submit|close|adjust|prepare|add|complete|correct|pass|reject|boss|finance|request|block|reassign|urge)(?:_|$)/u.test(method) ||
      ['admin_login', 'partner_login', 'sms_login', 'logout'].includes(method)) return '写入'
  return '读写待核对'
}

export function buildIntegrationEntries(rpcMethods, source, inspections = {}) {
  const contracts = readIntegrationContracts(source, rpcMethods)
  const names = readIntegrationNames(source, rpcMethods)
  const domainLabels = new Map(parsedDocument(source).sections
    .filter((section) => section.level === 3)
    .flatMap((section) => section.names
      .filter((name) => Object.hasOwn(rpcMethods, name))
      .map((name) => [name, { label: section.heading.title.replace(name, '').trim() || name, heading: section.heading }])))
  return Object.entries(rpcMethods)
    .flatMap(([domain, methods]) =>
      [...new Set(Object.values(methods))].map((method) => ({
        key: `${domain}.${method}`,
        domain,
        domainLabel: domainLabels.get(domain)?.label || domain,
        purposeLocation: domainLabels.has(domain) ? buildDevDocsLocation({
          path: INTEGRATION_API_DOCUMENT, headingId: domainLabels.get(domain).heading.id,
        }) : null,
        method,
        operationLabel: integrationOperation(method),
        ...names.get(`${domain}.${method}`),
        inspection: inspections[domain]?.[method] || null,
        contract: contracts.get(`${domain}.${method}`) || null,
      }))
    )
    .sort((left, right) => left.key.localeCompare(right.key, 'en'))
}

export function integrationContractLocation(contract) {
  return buildDevDocsLocation({
    path: INTEGRATION_API_DOCUMENT,
    headingId: contract?.documentation?.heading?.id || contract?.heading?.id || '',
  })
}

// This is the permission registry's explanation, not the current caller's grant
// or a proof that all handler conditions have been enumerated.
export function integrationPermissions(permissions = []) {
  const byMethod = new Map()
  for (const permission of permissions) {
    if (!permission || typeof permission.permission_key !== 'string') {
      throw new Error('权限登记缺少权限标识')
    }
    const methods = Array.isArray(permission.usage?.backend_methods)
      ? permission.usage.backend_methods
      : []
    for (const reference of methods) {
      if (
        !reference ||
        typeof reference.domain !== 'string' ||
        typeof reference.method !== 'string'
      ) {
        throw new Error('权限登记的方法关联不完整')
      }
      const key = `${reference.domain}.${reference.method}`
      const values = byMethod.get(key) || []
      if (!values.some((item) => item.key === permission.permission_key)) {
        values.push({
          key: permission.permission_key,
          name: permission.name || permission.permission_key,
          // 同一权限可能覆盖多个页面和方法，不能把所有页面分配给每个方法。
          pages: (permission.usage.pages || [])
            .filter((page) => page.backend_methods?.some(({ domain, method }) =>
              domain === reference.domain && method === reference.method
            ))
            .map((page) => [page.name, page.section_name, page.control_name].filter(Boolean).join(' → '))
            .filter(Boolean),
          conditions: Array.isArray(permission.usage.conditions)
            ? permission.usage.conditions
            : [],
        })
      }
      byMethod.set(key, values)
    }
  }
  return byMethod
}

export function filterIntegrationEntries(entries, { domain = '', q = '' }) {
  const words = q.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return entries.filter(
    (entry) =>
      (!domain || entry.domain === domain) &&
      words.every((word) =>
        (`${entry.key} ${entry.domainLabel || ''} ${entry.label || ''} ${entry.description || ''} ${entry.contract?.documentation?.label || ''}`)
          .toLowerCase().includes(word)
      )
  )
}
