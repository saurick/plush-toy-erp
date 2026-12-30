import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileStamp, readThroughCache } from './devReadCache.mjs'
import { reworkReplayAssertion } from '../../scripts/qa/lib/rework-replay-evidence.mjs'
import { verifyTransactionRequestLogs } from '../../scripts/qa/lib/transaction-request-logs.mjs'
import { verifyIncomingHandoff } from '../../scripts/qa/lib/incoming-handoff.mjs'
import { readRepositoryIdentity } from '../../scripts/qa/lib/repository-identity.mjs'
import {
  CHAIN_AUDIT_BATCH_PATTERN,
  DEV_CHAIN_AUDIT_API,
  aggregateChainAuditStatus,
  chainAuditStepKeysWithEvidence,
  chainAuditFreshness,
  listPurchaseInboundEvidence,
  validateBusinessChainReport,
} from '../src/dev-workbench/config/devBusinessChainAudit.mjs'
import { isDevWorkbenchHttpsRequest, isDevWorkbenchRequest, isLocalWorkbenchRequest, isSameOriginRequest } from './devServerSecurity.mjs'
import {
  buildManualAcceptanceBusinessChainContract,
  compareBusinessChainReportDefinition,
  validateBusinessChainDefinitionSnapshot,
  buildBusinessChainReportDiagram,
} from '../../scripts/qa/manual-acceptance-business-chain-contract.mjs'

const REPORT_DIRECTORY = 'output/qa/business-chain-audit'
const MAX_JSON_BYTES = 8 * 1024 * 1024
const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024
const ISOLATED_BROWSER_SCOPES = new Set(['purchase-chain', 'fulfillment-chains', 'fulfillment-branches'])
const CONTENT_TYPES = Object.freeze({
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
})

function invalid(
  message = '报告文件不完整或已变化，请核对原始批次',
  statusCode = 422
) {
  return Object.assign(new Error(message), { statusCode })
}
function safeRelative(value) {
  return (
    typeof value === 'string' &&
    value.length <= 1024 &&
    !/[\\:%?#]/u.test(value) &&
    !Array.from(value).some(
      (char) => char.codePointAt(0) < 32 || char.codePointAt(0) === 127
    ) &&
    value.split('/').every((part) => part && !part.startsWith('.'))
  )
}
async function checkedPath(root, relative, directory = false) {
  if (!safeRelative(relative)) throw invalid('证据路径无效', 400)
  let candidate = root
  const parts = relative.split('/')
  for (let i = 0; i < parts.length; i += 1) {
    candidate = path.join(candidate, parts[i])
    const info = await lstat(candidate)
    if (
      info.isSymbolicLink() ||
      (i < parts.length - 1 || directory ? !info.isDirectory() : !info.isFile())
    ) {
      throw invalid()
    }
  }
  if ((await realpath(candidate)) !== candidate) throw invalid()
  return candidate
}
async function readFile(root, relative, maxBytes = MAX_JSON_BYTES) {
  const file = await checkedPath(root, relative)
  const before = await lstat(file)
  if (before.size > maxBytes) throw invalid('证据文件超过读取上限', 413)
  const handle = await open(
    file,
    constants.O_RDONLY + (constants.O_NOFOLLOW || 0) + constants.O_NONBLOCK
  )
  try {
    const info = await handle.stat()
    if (
      !info.isFile() ||
      info.ino !== before.ino ||
      info.dev !== before.dev ||
      info.size !== before.size
    ) {
      throw invalid()
    }
    const buffer = Buffer.alloc(info.size + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        size,
        buffer.length - size,
        null
      )
      if (!bytesRead) break
      size += bytesRead
    }
    const after = await handle.stat()
    if (
      size !== info.size ||
      after.mtimeMs !== info.mtimeMs ||
      after.size !== info.size ||
      (await realpath(file)) !== file
    ) {
      throw invalid()
    }
    return buffer.subarray(0, size)
  } finally {
    await handle.close()
  }
}
async function readJson(root, relative) {
  return JSON.parse((await readFile(root, relative)).toString('utf8'))
}
function verifyBytes(bytes, entry) {
  if (
    bytes.length !== entry.bytes ||
    createHash('sha256').update(bytes).digest('hex') !== entry.sha256
  ) {
    throw invalid()
  }
}

async function readVerifiedFile(directory, entry, maxBytes = MAX_JSON_BYTES) {
  const bytes = await readFile(directory, entry.path, maxBytes)
  verifyBytes(bytes, entry)
  return bytes
}
function artifactEntry(entry) {
  return (
    safeRelative(entry?.path) &&
    Object.hasOwn(CONTENT_TYPES, path.extname(entry.path)) &&
    Number.isSafeInteger(entry.bytes) &&
    entry.bytes >= 0 &&
    entry.bytes <= MAX_ARTIFACT_BYTES &&
    /^[a-f0-9]{64}$/u.test(entry.sha256 || '')
  )
}
async function batchDirectory(root, batch) {
  if (!CHAIN_AUDIT_BATCH_PATTERN.test(batch || '')) {
    throw invalid('批次标识无效', 400)
  }
  return checkedPath(root, `${REPORT_DIRECTORY}/${batch}`, true)
}
async function readBatch(root, batch) {
  const directory = await batchDirectory(root, batch)
  const manifest = await readJson(directory, 'artifact-manifest.json')
  if (!Array.isArray(manifest.files) || manifest.files.length > 3000) {
    throw invalid()
  }
  const files = manifest.files
    .filter(artifactEntry)
    .map(({ path: file, bytes, sha256 }) => ({ path: file, bytes, sha256 }))
  if (new Set(files.map((file) => file.path)).size !== files.length) {
    throw invalid()
  }
  const reportEntry = files.find((file) => file.path === 'report.json')
  if (!reportEntry) throw invalid()
  const bytes = await readVerifiedFile(directory, reportEntry)
  const report = validateBusinessChainReport(JSON.parse(bytes.toString('utf8')))
  if (Object.hasOwn(report, 'definitionSnapshot')) {
    validateBusinessChainDefinitionSnapshot(
      report.definitionSnapshot,
      report.chains
    )
  }
  // The archive receipt lives beside the archive so it can bind the completed ZIP.
  try {
    const bundle = await readJson(directory, 'bundle-receipt.json')
    const entry = {
      path: bundle.archive,
      bytes: bundle.bytes,
      sha256: bundle.sha256,
    }
    if (
      artifactEntry(entry) &&
      path.extname(entry.path) === '.zip' &&
      !files.some((file) => file.path === entry.path)
    ) {
      files.push(entry)
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return { directory, report, files }
}

async function readBatchExecution({ directory, report, files }) {
  const entry = files.find(({ path: file }) => file === 'lifecycle.json')
  if (!entry) return { status: 'missing' }
  try {
    const bytes = await readVerifiedFile(directory, entry)
    const lifecycle = JSON.parse(bytes.toString('utf8'))
    // 目录只列清单，打开含独立断言的批次时再读原证，避免逐批加载所有请求日志。
    const assertions = report.chains.flatMap((chain) => chain.scenarios.filter((row) => row.assertion))
    if (assertions.length) {
      const raw = files.find((file) => file.path === 'execution.json')
      const logs = files.find((file) => file.path === 'requests.log')
      if (!raw || !logs || lifecycle.status !== 'passed' || lifecycle.cleanup?.passed !== true ||
          raw.sha256 !== lifecycle.fulfillmentEvidence?.browserDigest ||
          logs.sha256 !== lifecycle.fulfillmentEvidence?.requestDigest) return { status: 'unverified' }
      const receipt = JSON.parse(await readVerifiedFile(directory, raw))
      if (receipt.runID !== lifecycle.runID || !path.basename(directory).endsWith(`-${receipt.runID}`) ||
          receipt.definitionSnapshot?.digest !== report.definitionSnapshot.digest ||
          receipt.simulatedOnly !== true || receipt.status !== 'passed') return { status: 'unverified' }
      const requests = await readVerifiedFile(directory, logs, MAX_ARTIFACT_BYTES)
      verifyTransactionRequestLogs(receipt, requests.toString('utf8'))
      const chain = report.definitionSnapshot.chains.find((row) => row.key === 'production_exception')
      const scenario = chain.scenarios.find((row) => row.kind === 'idempotency')
      const { assertion } = reworkReplayAssertion(receipt, chain, scenario)
      if (assertions.length !== 1 || !isDeepStrictEqual(assertion, assertions[0].assertion)) return { status: 'unverified' }
    }
    const handoff = lifecycle.scope === 'incoming-quality-handoff'
    let observations
    if (handoff) {
      const raw = files.find((file) => file.path === 'handoff.json')
      if (!raw || lifecycle.cleanup !== true || lifecycle.handoffDigest !== raw.sha256 ||
          path.basename(directory) !== `${lifecycle.scope}-${lifecycle.runID}` ||
          lifecycle.source?.fingerprint !== report.scope.sourceFingerprint) return { status: 'unverified' }
      const receipt = JSON.parse(await readVerifiedFile(directory, raw))
      if (receipt.runID !== lifecycle.runID || receipt.status !== 'passed' || lifecycle.status !== 'passed' ||
          receipt.sourceIdentity?.fingerprint !== lifecycle.source.fingerprint ||
          receipt.sourceIdentity?.commit !== lifecycle.source.commit ||
          receipt.receipt.no !== report.scope.data) return { status: 'unverified' }
      verifyIncomingHandoff(receipt)
      // 数量与流水笔数只来自同批核验后的行明细，报告原文中的流水编号不能用作笔数。
      const { lines: [accepted, rejected], txns, dispositions } = receipt.stages.at(-1)
      const count = (line) => txns.filter((txn) => txn.source_line_id === line.id).length
      observations = {
        'purchase_quality:posts_fact:purchase_accepted': { line: accepted.id, summary: '判定合格，仓库任务可办' },
        'purchase_accepted:posts_fact:purchase_lot': { line: accepted.id, summary: `入库 +${txns[0].quantity} ${accepted.unit} · 流水 ${count(accepted)} 笔` },
        'rejected_purchase_quality:creates_fact_draft:purchase_disposition': { line: rejected.id, summary: '质检拒收，采购任务可办' },
        'purchase_disposition:returns:vendor_return_result': { line: rejected.id, summary: `退厂 ${dispositions[0].quantity} ${rejected.unit} · 库存流水 ${count(rejected)} 笔` },
      }
    }
    if (
      lifecycle.simulatedOnly === true &&
      lifecycle.source?.commit === report.scope.sourceCommit &&
      lifecycle.finishedAt === report.generatedAt &&
      ['passed', 'failed'].includes(lifecycle.status) &&
      (handoff || ISOLATED_BROWSER_SCOPES.has(lifecycle.scope))
    ) {
      return {
        status: 'verified',
        environment: '执行机本地 · 隔离 PostgreSQL · 模拟数据',
        finishedAt: lifecycle.finishedAt,
        command: `node scripts/qa/transaction-browser-isolated.mjs --run --${handoff ? 'quality-handoff' : lifecycle.scope}`,
        outcome: lifecycle.status,
        ...(observations ? { observations } : {}),
      }
    }
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing' }
  }
  return { status: 'unverified' }
}

export function createDevBusinessChainAuditService({
  projectRoot,
  readIdentity = readRepositoryIdentity,
  readDefinition = async () => buildManualAcceptanceBusinessChainContract().definitionSnapshot,
} = {}) {
  const root = () => realpath(path.resolve(projectRoot || process.cwd()))
  const batchCache = new Map()
  const nodeCache = new Map()
  const listings = new Map()
  async function listBatches() {
    const project = await root()
    let directory
    try {
      directory = await checkedPath(project, REPORT_DIRECTORY, true)
    } catch (error) {
      if (error.code === 'ENOENT') {
        batchCache.clear()
        return { batches: [] }
      }
      throw error
    }
    const entries = await readdir(directory, { withFileTypes: true })
    const batches = []
    const candidates = entries.filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.isSymbolicLink() &&
        CHAIN_AUDIT_BATCH_PATTERN.test(entry.name)
    )
    if (candidates.length > 200) {
      throw invalid('报告批次超过读取上限，请归档历史批次', 413)
    }
    const current = new Set(candidates.map((entry) => entry.name))
    for (const name of batchCache.keys()) if (!current.has(name)) batchCache.delete(name)
    for (const entry of candidates) {
      try {
        const folder = path.join(directory, entry.name)
        const stamps = await Promise.all([folder, ...['artifact-manifest.json', 'report.json', 'bundle-receipt.json']
          .map((file) => path.join(folder, file))].map(fileStamp))
        const summary = await readThroughCache(batchCache, entry.name, Infinity, async () => {
          const { report, files } = await readBatch(project, entry.name)
          return {
            id: entry.name,
            status: 'ready',
            title: report.title,
            stepStatus: aggregateChainAuditStatus(report.chains),
            stepCount: report.scope.stepCount,
            passedSteps: report.metrics.stepStates.passed || 0,
            generatedAt: report.generatedAt,
            sourceCommit: report.scope.sourceCommit,
            chainKeys: report.chains.map((chain) => chain.key),
            stepKeysWithEvidence: chainAuditStepKeysWithEvidence(report, files),
            purchaseInboundEvidence: listPurchaseInboundEvidence(report, files),
          }
        }, { version: stamps.join('|') })
        batches.push(structuredClone(summary))
      } catch {
        batchCache.delete(entry.name)
        batches.push({
          id: entry.name,
          status: 'invalid',
          message: '报告缺失、损坏或证据摘要不匹配',
        })
      }
    }
    batches.sort((a, b) =>
      String(b.generatedAt || b.id).localeCompare(
        String(a.generatedAt || a.id)
      )
    )
    return { batches }
  }
  return {
    list() {
      return readThroughCache(listings, root, 0, listBatches)
    },
    async nodeEvidence(local, index, customerKey, refresh) {
      const project = await root()
      const { readNodeEvidence } = await import('./devNodeEvidence.mjs')
      return readNodeEvidence({
        cache: nodeCache,
        refresh,
        root: project,
        local,
        index,
        customerKey,
        list: this.list,
        identity: readIdentity,
        read: async (id) => {
          const evidence = await readBatch(project, id)
          const lifecycle = evidence.files.find((file) => file.path === 'lifecycle.json')
          if (!lifecycle) return null
          const execution = await readBatchExecution(evidence)
          if (execution.status !== 'verified') return null
          const { source } = JSON.parse(await readVerifiedFile(evidence.directory, lifecycle))
          const comparison = local && compareBusinessChainReportDefinition(evidence.report, await readDefinition(project))
          return { report: evidence.report, files: evidence.files, execution, source, comparison }
        },
      })
    },
    async report(batch) {
      const project = await root()
      const batchEvidence = await readBatch(project, batch)
      const { report, files } = batchEvidence
      const [currentRepository, currentDefinition, execution] = await Promise.all([
        readIdentity(project).catch(() => null),
        readDefinition(project),
        readBatchExecution(batchEvidence),
      ])
      const { git: _git, scope, ...observations } = report
      const {
        frozenCopy: _frozenCopy,
        sourceWorkspace: _sourceWorkspace,
        ...publicScope
      } = scope
      return {
        batch,
        report: { ...observations, scope: publicScope },
        files,
        execution,
        currentRepository,
        freshness: chainAuditFreshness(report, currentRepository),
        definitionComparison: compareBusinessChainReportDefinition(
          report,
          currentDefinition
        ),
        definitionDiagram: buildBusinessChainReportDiagram(report),
      }
    },
    async artifact(batch, file) {
      const project = await root()
      if (!safeRelative(file)) throw invalid('证据路径无效', 400)
      const { directory, files } = await readBatch(project, batch)
      const entry = files.find((item) => item.path === file)
      if (!entry) throw invalid('该文件不在报告证据清单中', 404)
      const bytes = await readVerifiedFile(directory, entry, MAX_ARTIFACT_BYTES)
      return {
        bytes,
        contentType: CONTENT_TYPES[path.extname(file)],
        filename: path.basename(file),
      }
    },
  }
}

function sendJson(response, statusCode, value) {
  response.statusCode = statusCode
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(value))
}

export function createDevBusinessChainAuditMiddleware(options) {
  const service = createDevBusinessChainAuditService(options)
  return async (request, response, next) => {
    const url = new URL(request.url || '/', 'http://localhost')
    if (
      url.pathname !== DEV_CHAIN_AUDIT_API &&
      !url.pathname.startsWith(`${DEV_CHAIN_AUDIT_API}/`)
    ) {
      return next()
    }
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'no-referrer')
    if (
      !isDevWorkbenchRequest(request) ||
      (request.headers?.['sec-fetch-site'] &&
        !['same-origin', 'none'].includes(request.headers['sec-fetch-site']))
    ) {
      return sendJson(response, 403, {
        message: '请通过研发控制台的受控连接访问',
      })
    }
    if (request.method !== 'GET') {
      response.setHeader('allow', 'GET')
      return sendJson(response, 405, { message: '链路报告仅支持读取' })
    }
    try {
      const allowed = url.pathname.endsWith('/artifact')
        ? ['batch', 'file']
        : url.pathname.endsWith('/report')
          ? ['batch']
          : []
      if (
        [...url.searchParams.keys()].some(
          (key) =>
            !allowed.includes(key) || url.searchParams.getAll(key).length !== 1
        )
      ) {
        throw invalid('查询参数无效', 400)
      }
      if (url.pathname === `${DEV_CHAIN_AUDIT_API}/node-evidence`) {
        const { headers } = request
        const protocol = isDevWorkbenchHttpsRequest(request) ? 'https:' : 'http:'
        const { origin } = new URL(`${protocol}//${headers.host}`)
        if (headers['sec-fetch-site'] !== 'same-origin' ||
            (headers.origin !== undefined && (!isSameOriginRequest(request) || headers.origin !== origin)) ||
            (headers.referer !== undefined && (!URL.canParse(headers.referer) || new URL(headers.referer).origin !== origin)) ||
            headers['transfer-encoding'] || Number(headers['content-length'] || 0) !== 0) {
          return sendJson(response, 403, { message: '仅允许同源查阅节点证据' })
        }
        const local = isLocalWorkbenchRequest(request, options.localWorkbench) &&
          !Object.keys(headers).some((key) => key === 'forwarded' || key.startsWith('x-forwarded-'))
        return sendJson(response, 200, await service.nodeEvidence(local, local && await options.readSymbols?.(), options.customerKey, headers['x-refresh-evidence'] === '1'))
      }
      if (url.pathname === DEV_CHAIN_AUDIT_API) {
        return sendJson(response, 200, await service.list())
      }
      if (url.pathname === `${DEV_CHAIN_AUDIT_API}/report`) {
        return sendJson(
          response,
          200,
          await service.report(url.searchParams.get('batch'))
        )
      }
      if (url.pathname === `${DEV_CHAIN_AUDIT_API}/artifact`) {
        const artifact = await service.artifact(
          url.searchParams.get('batch'),
          url.searchParams.get('file')
        )
        response.statusCode = 200
        response.setHeader('content-type', artifact.contentType)
        response.setHeader('content-length', artifact.bytes.length)
        response.setHeader(
          'content-disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(artifact.filename).replace(/'/gu, '%27')}`
        )
        response.setHeader(
          'content-security-policy',
          "sandbox; default-src 'none'"
        )
        return response.end(artifact.bytes)
      }
      return sendJson(response, 404, { message: '报告入口不存在' })
    } catch (error) {
      const missing = error.code === 'ENOENT'
      return sendJson(response, missing ? 404 : error.statusCode || 422, {
        message: missing
          ? '报告或证据文件不存在'
          : error.statusCode
            ? error.message
            : '报告读取失败，请核对批次格式与证据清单',
      })
    }
  }
}

export function createDevBusinessChainAuditPlugin(options) {
  let symbols
  return {
    name: 'plush-dev-business-chain-audit',
    // Only the local development startup prepares AST evidence. GET never starts a compiler.
    buildStart() {
      if (options.localWorkbench) {
        symbols = import('../../scripts/qa/lib/business-test-symbols.mjs')
          .then(({ indexBusinessTests }) => indexBusinessTests(options.projectRoot))
          .catch(() => null)
      }
    },
    configureServer(server) {
      server.middlewares.use(createDevBusinessChainAuditMiddleware({
        ...options,
        readSymbols: () => symbols,
        readDefinition: async (project) => {
          // Vite invalidates this module and its source dependencies on change.
          const contract = await server.ssrLoadModule(path.join(project, 'scripts/qa/manual-acceptance-business-chain-contract.mjs'))
          return contract.buildManualAcceptanceBusinessChainContract().definitionSnapshot
        },
      }))
    },
  }
}
