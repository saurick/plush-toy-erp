import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { readThroughCache } from './devReadCache.mjs'
import { DEV_TESTING_ACTIONS, listDevTestingOperations, readDevTestingOperation, readDevTestingOperationByIdempotencyKey, resolveDevTestingOperationStore } from '../../scripts/qa/dev-testing-operation-store.mjs'
import { readDevQaExecutionLock } from '../../scripts/qa/dev-qa-execution-lock.mjs'
import {
  readRepositoryIdentity,
  repositoryIdentitiesEqual,
} from '../../scripts/qa/lib/repository-identity.mjs'
import { EVIDENCE_WRITE_DENIED, isDevWorkbenchRequest, sendQaJson as sendJson } from './devServerSecurity.mjs'
import { pressureDataScale } from '../src/dev-workbench/config/devPressureData.mjs'
import {
  readCurrentPressureSource,
  readDevPressureReports,
} from './devQaPressureReports.mjs'
import { BUSINESS_CHAIN_RULE_ACTION, businessChainRuleBatch } from '../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { planChainRuleCheck } from '../../scripts/qa/business-chain-rule-check.mjs'
import { CYCLE_ACTION, FLOW_API } from '../src/dev-workbench/config/devFlowProposal.mjs'
import { createFlowHandler, cycleDirectory } from './devFlowTrials.mjs'
import { RPC_EXAMPLE_OPERATION_ENV } from '../../scripts/lib/rpc-contract-review-node.mjs'
import { DEV_QA_TESTING_ROUNDS } from '../src/dev-workbench/config/devVerificationRoundPaths.mjs'
import { createDevVerificationRoundService } from './devVerificationRoundService.mjs'
import { VerificationRoundError } from './devVerificationRoundStore.mjs'
import { NAMED_WEB_RULE_ACTION, requireNamedWebRule } from '../../scripts/qa/lib/named-web-rule-contract.mjs'
import { DEV_TESTING_PROJECT_MAP_API } from '../src/dev-workbench/config/devTestingProjectReader.mjs'
import { assertExactKeys } from '../../scripts/qa/lib/dev-operation-record.mjs'

export const DEV_QA_TESTING_API_PATH = '/__dev/api/qa/testing'
export const DEV_QA_TESTING_SESSION_API_PATH = `${DEV_QA_TESTING_API_PATH}/session`
export const DEV_QA_TESTING_PLAN_API_PATH = `${DEV_QA_TESTING_API_PATH}/plan`
export const DEV_QA_TESTING_ACTION_API_PATH = `${DEV_QA_TESTING_API_PATH}/actions`
export const DEV_QA_TESTING_OPERATION_API_PREFIX = `${DEV_QA_TESTING_API_PATH}/operations`
export const DEV_QA_PRESSURE_REPORTS_API_PATH = `${DEV_QA_TESTING_API_PATH}/pressure-reports`
const ROUND_PATH = new RegExp(`^${DEV_QA_TESTING_ROUNDS}/([0-9a-f-]{36})(/evidence)?$`, 'u')
export const DEV_QA_TESTING_PUBLIC_OPERATION_KIND =
  'plush.dev-qa-testing-operation-public'

const OPERATION_PATH_PATTERN = new RegExp(
  `^${DEV_QA_TESTING_OPERATION_API_PREFIX}/([0-9a-f-]{36})$`,
  'u'
)
const IDEMPOTENCY_PATTERN =
  /^testing:(fast|role-access|field-linkage|business-consistency|rpc-examples|chain-rules|named-web|production-cycle|pressure-quick|pressure-capacity):[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const EXPECTED_GIT_HOOKS_PATH = '.githooks'
const GIT_HOOK_FILE_CHECKS = Object.freeze([
  Object.freeze({ key: 'pre-commit-entry', path: '.githooks/pre-commit' }),
  Object.freeze({ key: 'commit-msg-entry', path: '.githooks/commit-msg' }),
  Object.freeze({ key: 'pre-push-entry', path: '.githooks/pre-push' }),
  Object.freeze({
    key: 'pre-commit-runner',
    path: 'scripts/git-hooks/pre-commit.sh',
  }),
  Object.freeze({
    key: 'commit-msg-runner',
    path: 'scripts/git-hooks/commit-msg.sh',
  }),
  Object.freeze({
    key: 'pre-push-runner',
    path: 'scripts/git-hooks/pre-push.sh',
  }),
  Object.freeze({ key: 'prepare-push', path: 'scripts/qa/prepare-push.sh' }),
])

const hookPaths = new Map()
const exec = promisify(execFile)
async function readConfiguredGitHooksPath(root) {
  try {
    return await readThroughCache(hookPaths, root, 3000, async () => {
      const { stdout } = await exec('git', ['config', '--get', 'core.hooksPath'], {
        cwd: root,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
        encoding: 'utf8',
        timeout: 3000,
      })
      return stdout.trim()
    })
  } catch {
    return ''
  }
}

function readExecutableFileStatus(root, sourcePath) {
  try {
    const stats = statSync(path.join(root, sourcePath))
    if (!stats.isFile()) return 'invalid'
    const permissions = stats.mode % 0o1000
    const executable = [0o100, 0o010, 0o001].some(
      (bit) => Math.floor(permissions / bit) % 2 === 1
    )
    return executable ? 'ready' : 'not_executable'
  } catch (error) {
    return error?.code === 'ENOENT' ? 'missing' : 'invalid'
  }
}

export async function readDevQaGitHookGovernance(
  projectRoot,
  {
    readConfiguredPath = readConfiguredGitHooksPath,
    readFileStatus = readExecutableFileStatus,
  } = {}
) {
  const root = path.resolve(projectRoot || process.cwd())
  const configuredPath = String(await readConfiguredPath(root) || '').trim()
  const pathReady = configuredPath === EXPECTED_GIT_HOOKS_PATH
  const checks = [
    {
      key: 'hooks-path',
      status: pathReady ? 'ready' : 'misconfigured',
    },
    ...GIT_HOOK_FILE_CHECKS.map((check) => ({
      key: check.key,
      status: readFileStatus(root, check.path),
    })),
  ]
  return {
    status: checks.every((check) => check.status === 'ready')
      ? 'ready'
      : 'blocked',
    expectedHooksPath: EXPECTED_GIT_HOOKS_PATH,
    configuredHooksPath: pathReady
      ? EXPECTED_GIT_HOOKS_PATH
      : configuredPath
        ? '其他路径'
        : '未配置',
    checks,
  }
}

export function validateDevQaTestingAction(value) {
  assertExactKeys(value, ['action', 'payload'], 'testing action')
  if (!DEV_TESTING_ACTIONS.includes(value.action)) {
    throw new Error('testing action is not allowlisted')
  }
  assertExactKeys(
    value.payload,
    value.action === CYCLE_ACTION ? ['idempotencyKey', 'proposalId'] : value.action.startsWith('pressure-')
      ? ['idempotencyKey', 'dataScale']
      : value.action === BUSINESS_CHAIN_RULE_ACTION
        ? ['idempotencyKey', 'chainKey']
        : value.action === NAMED_WEB_RULE_ACTION ? ['idempotencyKey', 'testId'] : ['idempotencyKey'],
    'testing action payload'
  )
  if (value.action === CYCLE_ACTION && (typeof value.payload.proposalId !== 'string' || !/^[0-9a-f]{64}$/u.test(value.payload.proposalId))) throw new Error('invalid flow proposal')
  if (value.action.startsWith('pressure-'))
    { pressureDataScale(value.payload.dataScale) }
  if (value.action === BUSINESS_CHAIN_RULE_ACTION) {
    planChainRuleCheck(value.payload.chainKey)
  }
  if (value.action === NAMED_WEB_RULE_ACTION) requireNamedWebRule(value.payload.testId)
  const match = IDEMPOTENCY_PATTERN.exec(
    String(value.payload.idempotencyKey || '')
  )
  if (match?.[1] !== value.action) {
    throw new Error('testing action payload is invalid')
  }
  return value
}

function shellQuote(value) {
  const text = String(value)
  const singleQuote = String.fromCodePoint(39)
  const escapedSingleQuote = String.fromCodePoint(39, 34, 39, 34, 39)
  return /^[A-Za-z0-9_./:=@+-]+$/u.test(text)
    ? text
    : `${singleQuote}${text.replaceAll(singleQuote, escapedSingleQuote)}${singleQuote}`
}

function publicPlanCommand(selected) {
  const body = [selected.bin, ...selected.args].map(shellQuote).join(' ')
  return {
    id: selected.id,
    scope: selected.scope,
    label: selected.label,
    cwd: selected.cwd,
    command: selected.cwd === '.' ? body : `(cd ${selected.cwd} && ${body})`,
  }
}

async function collectAffectedValidationPlan(root) {
  const affectedModuleUrl = pathToFileURL(
    path.join(root, 'scripts/qa/affected.mjs')
  ).href
  const { buildAffectedPlan, collectChangedFiles } = await import(
    affectedModuleUrl
  )
  return buildAffectedPlan(collectChangedFiles({ root }), { root })
}

export function buildDevQaTestingCommand({
  action,
  nodeRuntime,
  operationId,
  projectRoot,
  dataScale,
  chainKey,
  testId,
  proposalId,
}) {
  if (action.startsWith('pressure-')) pressureDataScale(dataScale)
  if (action === BUSINESS_CHAIN_RULE_ACTION) planChainRuleCheck(chainKey)
  if (action === NAMED_WEB_RULE_ACTION) requireNamedWebRule(testId)
  if (action === CYCLE_ACTION && !/^[0-9a-f]{64}$/u.test(proposalId)) throw new Error('missing production proposal')
  const commands = {
    [CYCLE_ACTION]: action === CYCLE_ACTION ? ['scripts/qa/transaction-browser-isolated.mjs', '--run', '--production-cycle', '--out', cycleDirectory(operationId)] : null,
    [NAMED_WEB_RULE_ACTION]: ['scripts/qa/named-web-rule-check.mjs', testId, operationId],
    [BUSINESS_CHAIN_RULE_ACTION]: action === BUSINESS_CHAIN_RULE_ACTION ? [
      'scripts/qa/business-chain-rule-check.mjs',
      '--chain',
      chainKey,
      '--batch',
      businessChainRuleBatch(operationId),
      '--run',
    ] : null,
    fast: [
      'scripts/qa/run-gate-with-receipt.mjs',
      '--gate',
      'fast',
      '--out',
      `output/dev-workbench/receipts/fast-oneclick-${operationId}.json`,
    ],
    'role-access': [
      'scripts/qa/yoyoosun-role-jsonrpc-access.mjs',
      '--report',
      'output/qa/yoyoosun-role-jsonrpc-access/report.json',
    ],
    'field-linkage': ['scripts/qa/erp-field-linkage.mjs'],
    'business-consistency': [
      'scripts/qa/business-data-consistency.mjs',
      '--write',
    ],
    'rpc-examples': ['scripts/gen-public-contracts.mjs', '--verify-examples'],
    'pressure-quick': [
      'scripts/qa/pressure-isolated-lifecycle.mjs',
      '--run',
      '--profile',
      'quick',
      '--data-scale',
      dataScale,
      '--out',
      `output/qa/pressure/workbench-${operationId}/lifecycle.json`,
    ],
    'pressure-capacity': [
      'scripts/qa/pressure-isolated-lifecycle.mjs',
      '--run',
      '--profile',
      'capacity',
      '--data-scale',
      dataScale,
      '--out',
      `output/qa/pressure/workbench-${operationId}/lifecycle.json`,
    ],
  }
  if (!DEV_TESTING_ACTIONS.includes(action)) {
    throw new Error('testing command action is not allowlisted')
  }
  return {
    command: nodeRuntime,
    args: commands[action],
    cwd: projectRoot,
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: '0',
      ...(action === CYCLE_ACTION ? { PLUSH_QA_PRODUCTION_PROPOSAL: proposalId } : {}),
      ...(action === 'rpc-examples' ? { [RPC_EXAMPLE_OPERATION_ENV]: operationId } : {}),
      PATH: [path.dirname(nodeRuntime), String(process.env.PATH || '')]
        .filter(Boolean)
        .join(path.delimiter),
    },
  }
}

function publicOperation(operation) {
  if (!operation) return null
  return {
    kind: DEV_QA_TESTING_PUBLIC_OPERATION_KIND,
    id: operation.id,
    action: operation.action,
    ...(operation.dataScale ? { dataScale: operation.dataScale } : {}),
    ...(operation.action === BUSINESS_CHAIN_RULE_ACTION ? { chainKey: operation.chainKey } : {}),
    ...(operation.action === NAMED_WEB_RULE_ACTION ? { testId: operation.testId } : {}),
    repository: operation.repository,
    status: operation.status,
    stage: operation.stage,
    outcome: operation.outcome,
    exitCode: operation.exitCode,
    revision: operation.revision,
    createdAt: operation.createdAt,
    updatedAt: operation.updatedAt,
    finishedAt: operation.finishedAt,
    message: operation.message,
  }
}

function busyProjection(lock) {
  if (!lock) return { active: false, kind: '', profile: '' }
  return {
    active: true,
    kind: lock.kind,
    profile: lock.profile,
  }
}

export function createDevQaTestingService({
  projectRoot,
  operationStore,
  readRepositoryState = readRepositoryIdentity,
  collectPlan = collectAffectedValidationPlan,
  readHookGovernance = readDevQaGitHookGovernance,
  readPressureReports = readDevPressureReports,
  readPressureSource = readCurrentPressureSource,
  now = () => new Date(),
} = {}) {
  const root = path.resolve(projectRoot || process.cwd())
  const store = operationStore || resolveDevTestingOperationStore(root)
  return {
    readArchivedAttempt({ operationId, key }) {
      return publicOperation(operationId
        ? readDevTestingOperation(store, operationId)
        : readDevTestingOperationByIdempotencyKey(store, key))
    },
    async plan() {
      const repository = await readRepositoryState(root)
      const affected = await collectPlan(root)
      const currentRepository = await readRepositoryState(root)
      if (!repositoryIdentitiesEqual(repository, currentRepository)) {
        const error = new Error('repository changed while planning')
        error.code = 'DEV_QA_REPOSITORY_CHANGED'
        throw error
      }
      return {
        kind: 'plush.dev-qa-testing-plan',
        generatedAt: now().toISOString(),
        repository,
        changedCount: affected.changedFiles.length,
        affectedScopes: affected.affectedScopes,
        maxAffectedScope: affected.maxAffectedScope,
        localGate: affected.localGate,
        commands: affected.commands.map(publicPlanCommand),
        followUps: affected.followUps.map(({ scope, text }) => ({
          scope,
          text,
        })),
        prePushGate: affected.prePushGate,
      }
    },
    async summary() {
      const hooks = await readHookGovernance(root)
      const operations = listDevTestingOperations(store, { limit: 1000 })
      return {
        kind: 'plush.dev-qa-testing-summary',
        busy: busyProjection(readDevQaExecutionLock(store)),
        hooks,
        operations: Object.fromEntries(
          DEV_TESTING_ACTIONS.filter((action) => action !== NAMED_WEB_RULE_ACTION && action !== CYCLE_ACTION).map((action) => [
            action,
            publicOperation(
              operations.find((operation) => operation.action === action) ||
                null
            ),
          ])
        ),
      }
    },
    listCycles() {
      // Only identify candidates here. Opening a run checks the model and the complete receipt.
      return listDevTestingOperations(store, { limit: 1000 })
        .filter((op) => op.action === CYCLE_ACTION && op.exitCode === 0 &&
          ['completed', 'not_proven'].includes(op.status))
        .map(({ id, proposalId, finishedAt }) => ({ run: id, plan: proposalId, finishedAt }))
    },
    readCycle(operationId, proposalId) {
      const op = readDevTestingOperation(store, operationId)
      if (op?.action !== CYCLE_ACTION || op.proposalId !== proposalId) throw new Error('unknown trial')
      return op
    },
    readOperation(operationId) {
      return publicOperation(readDevTestingOperation(store, operationId))
    },
    async pressureReports(id = '') {
      const repository = await readRepositoryState(root)
      const currentSource = readPressureSource(root, repository.commit)
      const result = readPressureReports(root, { id, currentSource })
      const after = await readRepositoryState(root)
      if (!repositoryIdentitiesEqual(repository, after)) {
        const error = new Error(
          'repository changed while reading pressure reports'
        )
        error.code = 'DEV_QA_REPOSITORY_CHANGED'
        throw error
      }
      return result
    },
  }
}

export function createDevQaTestingMiddleware({
  projectRoot,
  readStructureHash,
  loadProjectMap = () => import('./devQaTestingProcessMap.mjs'),
  localWorkbench = false,
  service,
  roundService,
} = {}) {
  const testingService = service || createDevQaTestingService({ projectRoot })
  const root = path.resolve(projectRoot || process.cwd())
  const flowHandler = createFlowHandler({ root, localWorkbench, testingService, sendJson, readStructureHash })
  const rounds = roundService || createDevVerificationRoundService({ root, runner: testingService })
  return async (request, response, next) => {
    let requestUrl
    try {
      requestUrl = new URL(request.url || '/', 'http://localhost')
    } catch {
      next()
      return
    }
    const requestPath = requestUrl.pathname
    if (
      requestPath !== DEV_QA_TESTING_API_PATH &&
      !requestPath.startsWith(`${DEV_QA_TESTING_API_PATH}/`)
    ) {
      next()
      return
    }
    if ([DEV_QA_TESTING_SESSION_API_PATH, DEV_QA_TESTING_ACTION_API_PATH].includes(requestPath.replace(/\/$/u, ''))) {
      return sendJson(response, 403, EVIDENCE_WRITE_DENIED)
    }
    if (!isDevWorkbenchRequest(request)) {
      sendJson(response, 403, {
        status: 'failed',
        message: '开发工具只允许通过当前开发服务的本机或内网地址访问',
      })
      return
    }
    if (requestPath === FLOW_API || requestPath.startsWith(`${FLOW_API}/`)) return flowHandler(request, response, requestUrl)
    if (requestPath === DEV_TESTING_PROJECT_MAP_API) {
      if (!['GET', 'HEAD'].includes(request.method)) {
        sendJson(response, 405, { status: 'failed', message: '项目测试流程仅支持读取' }, { Allow: 'GET' })
        return
      }
      try {
        const { selectDevQaTestingMap } = await loadProjectMap(root)
        sendJson(response, 200, await selectDevQaTestingMap(root, requestUrl.searchParams))
      } catch (error) {
        const status = [400, 404, 503].includes(error?.status) ? error.status : 503
        sendJson(response, status, { status: 'failed', message: error?.status === status ? error.message : '项目测试流程暂时无法读取' })
      }
      return
    }
    try {
      const roundMatch = ROUND_PATH.exec(requestPath)
      if (['GET', 'HEAD'].includes(request.method) && !requestUrl.search && requestPath === DEV_QA_TESTING_ROUNDS) {
        sendJson(response, 200, { rounds: rounds.list() })
        return
      }
      if (['GET', 'HEAD'].includes(request.method) && !requestUrl.search && roundMatch) {
        const [, id, evidence] = roundMatch
        sendJson(response, 200, evidence ? { receipts: await rounds.evidence(id) } : { round: rounds.read(id) })
        return
      }
      if (
        ['GET', 'HEAD'].includes(request.method) &&
        requestPath === DEV_QA_TESTING_PLAN_API_PATH
      ) {
        if (requestUrl.search) {
          throw new Error('testing plan query is unsupported')
        }
        sendJson(response, 200, await testingService.plan())
        return
      }
      const operationMatch = OPERATION_PATH_PATTERN.exec(requestPath)
      if (
        ['GET', 'HEAD'].includes(request.method) &&
        requestPath === DEV_QA_PRESSURE_REPORTS_API_PATH
      ) {
        if (
          [...requestUrl.searchParams.keys()].some((key) => key !== 'id') ||
          requestUrl.searchParams.getAll('id').length > 1
        ) {
          throw new Error('pressure report query is unsupported')
        }
        sendJson(
          response,
          200,
          await testingService.pressureReports(
            requestUrl.searchParams.get('id') || ''
          )
        )
        return
      }
      if (['GET', 'HEAD'].includes(request.method) && operationMatch) {
        sendJson(response, 200, {
          kind: 'plush.dev-qa-testing-operation-result',
          operation: testingService.readOperation(operationMatch[1]),
        })
        return
      }
      if (['GET', 'HEAD'].includes(request.method) && requestPath === DEV_QA_TESTING_API_PATH) {
        if (requestUrl.search) {
          throw new Error('testing summary query is unsupported')
        }
        sendJson(response, 200, await testingService.summary())
        return
      }
      sendJson(
        response,
        405,
        { status: 'failed', message: '该开发接口不支持当前请求方法' },
        { Allow: 'GET' }
      )
    } catch (error) {
      if (error instanceof VerificationRoundError) {
        sendJson(response, error.status, { status: 'failed', message: error.message })
        return
      }
      if (error?.code === 'DEV_QA_REPOSITORY_CHANGED') {
        sendJson(response, 409, {
          status: 'not_proven',
          message: '生成计划期间代码发生变化，请重新生成',
        })
        return
      }
      sendJson(response, 400, {
        status: 'failed',
        message: '固定验证请求无效或当前无法执行',
      })
    }
  }
}

export function createDevQaTestingPlugin(options = {}) {
  return {
    name: 'plush-dev-qa-testing',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(createDevQaTestingMiddleware({
        ...options,
        // 目录、专题和搜索跟随 Vite 的依赖失效，避免与当前链路定义分属两个版本。
        loadProjectMap: (root) => server.ssrLoadModule(path.join(root, 'web/dev-server/devQaTestingProcessMap.mjs')),
        // A running workbench must compare a proposal with the same catalogue
        // Vite serves to the page, including changed rules and action bindings.
        readStructureHash: async (root) => {
          const trials = await server.ssrLoadModule(path.join(root, 'web/dev-server/devFlowTrials.mjs'))
          return trials.flowStructureHash
        },
      }))
    },
  }
}
