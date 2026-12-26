import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { processIsAlive } from './processIsAlive.mjs'
import {
  DEV_TESTING_ACTIONS,
  DEV_TESTING_OPERATION_ACTIVE_STATUSES,
  createOrReuseDevTestingOperation,
  listDevTestingOperations,
  readDevTestingOperation,
  readDevTestingOperationByIdempotencyKey,
  resolveDevTestingOperationStore,
  transitionDevTestingOperation,
} from '../../scripts/qa/dev-testing-operation-store.mjs'
import {
  acquireDevQaExecutionLock,
  attachDevQaExecutionChild,
  readDevQaExecutionLock,
  releaseDevQaExecutionLock,
} from '../../scripts/qa/dev-qa-execution-lock.mjs'
import {
  readRepositoryIdentity,
  repositoryIdentitiesEqual,
} from '../../scripts/qa/lib/repository-identity.mjs'
import {
  isSameOriginRequest,
  readJsonBody,
  isDevWorkbenchRequest,
  isLocalWorkbenchRequest,
} from './devServerSecurity.mjs'
import { resolveProjectNodeRuntime } from './devQaCoveragePlugin.mjs'
import { pressureDataScale } from '../src/dev-workbench/config/devPressureData.mjs'
import {
  readCurrentPressureSource,
  readDevPressureReports,
} from './devQaPressureReports.mjs'
import {
  BUSINESS_CHAIN_RULE_ACTION,
  businessChainRuleBatch,
  inspectBusinessChainRuleResults,
} from '../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { planChainRuleCheck } from '../../scripts/qa/business-chain-rule-check.mjs'
import { CYCLE_ACTION, FLOW_API } from '../src/dev-workbench/config/devFlowProposal.mjs'
import { createFlowHandler, cycleDirectory, requireProductionModel, verifyCycle } from './devFlowTrials.mjs'
import { createDevBusinessChainAuditService } from './devBusinessChainAuditPlugin.mjs'
import { RPC_EXAMPLE_OPERATION_ENV } from '../../scripts/lib/rpc-contract-review-node.mjs'
import { DEV_QA_TESTING_ROUNDS } from '../src/dev-workbench/config/devVerificationRoundPaths.mjs'
import { createDevVerificationRoundService } from './devVerificationRoundService.mjs'
import { VerificationRoundError } from './devVerificationRoundStore.mjs'
import { inspectNamedWebRuleReceipt, NAMED_WEB_RULE_ACTION, namedWebRuleReportPath, requireNamedWebRule } from '../../scripts/qa/lib/named-web-rule-contract.mjs'
import { DEV_TESTING_PROJECT_MAP_API } from '../src/dev-workbench/config/devTestingProjectReader.mjs'

export const DEV_QA_TESTING_API_PATH = '/__dev/api/qa/testing'
export const DEV_QA_TESTING_SESSION_API_PATH = `${DEV_QA_TESTING_API_PATH}/session`
export const DEV_QA_TESTING_PLAN_API_PATH = `${DEV_QA_TESTING_API_PATH}/plan`
export const DEV_QA_TESTING_ACTION_API_PATH = `${DEV_QA_TESTING_API_PATH}/actions`
export const DEV_QA_TESTING_OPERATION_API_PREFIX = `${DEV_QA_TESTING_API_PATH}/operations`
export const DEV_QA_PRESSURE_REPORTS_API_PATH = `${DEV_QA_TESTING_API_PATH}/pressure-reports`
const ROUND_PATH = new RegExp(`^${DEV_QA_TESTING_ROUNDS}/([0-9a-f-]{36})(/evidence)?$`, 'u')
export const DEV_QA_TESTING_PUBLIC_OPERATION_KIND =
  'plush.dev-qa-testing-operation-public'
export const MAX_QA_TESTING_REQUEST_BYTES = 4 * 1024

const OPERATION_PATH_PATTERN = new RegExp(
  `^${DEV_QA_TESTING_OPERATION_API_PREFIX}/([0-9a-f-]{36})$`,
  'u'
)
const IDEMPOTENCY_PATTERN =
  /^testing:(fast|role-access|field-linkage|business-consistency|rpc-examples|chain-rules|named-web|production-cycle|pressure-quick|pressure-capacity):[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const ACTION_MESSAGES = Object.freeze({
  [CYCLE_ACTION]: Object.freeze({
    running: '正在隔离环境按七个岗位办理同一张生产单',
    passed: '生产单与两批可发量已核对，隔离资源已回收',
    failed: '同单验收未通过，请核对本批执行记录',
  }),
  [NAMED_WEB_RULE_ACTION]: Object.freeze({
    running: '正在运行已登记的 Web 具名测试',
    passed: 'Web 具名测试通过，执行与计数已保存',
    failed: 'Web 具名测试未通过，请查看本轮原始断言结果',
  }),
  [BUSINESS_CHAIN_RULE_ACTION]: Object.freeze({
    running: '正在检查所选业务链的具名规则',
    passed: '本链后端规则检查完成，检查结果已保存',
    failed: '本链规则检查未通过，请查看检查项与执行记录',
  }),
  fast: Object.freeze({
    running: '正在运行开发门禁',
    passed: '开发门禁完成，回执已绑定稳定仓库身份',
    failed: '开发门禁未通过，请查看本地终端并修复后重试',
  }),
  'role-access': Object.freeze({
    running: '正在巡检九岗位权限与任务可见性',
    passed: '九岗位权限与任务可见性巡检完成，预期业务写入为零',
    failed: '岗位权限巡检未通过，请检查本地后端与角色配置',
    blocked: '本地后端或演示账号凭据尚未就绪，岗位巡检未执行',
  }),
  'field-linkage': Object.freeze({
    running: '正在运行字段联动专项',
    passed: '字段联动专项完成，新报告已原子发布',
    failed: '字段联动专项未通过，上一份报告保持不变',
  }),
  'business-consistency': Object.freeze({
    running: '正在核对业务数据精度、计算、缺值与快照',
    passed: '业务数据一致性专项通过，覆盖报告已更新',
    failed: '业务数据一致性专项未通过，请查看关键规则与用例证据',
  }),
  'rpc-examples': Object.freeze({
    running: '正在核对接口文档样例与实际服务响应',
    passed: '已登记接口样例执行通过，回执已绑定本次受测版本',
    failed: '接口样例核对未通过，请到接口合同查看执行回执',
  }),
  'pressure-quick': Object.freeze({
    running: '正在构建隔离环境并运行短档业务压力测试',
    passed: '短档压力测试完成，业务对账、恢复与资源清理通过',
    failed: '短档压力测试未通过，请查看压力测试报告',
  }),
  'pressure-capacity': Object.freeze({
    running: '正在构建隔离环境并运行十分钟容量压力测试',
    passed: '容量压力测试完成，业务对账、恢复与资源清理通过',
    failed: '容量压力测试未通过，请查看压力测试报告',
  }),
})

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

function readConfiguredGitHooksPath(root) {
  try {
    return execFileSync('git', ['config', '--get', 'core.hooksPath'], {
      cwd: root,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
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

export function readDevQaGitHookGovernance(
  projectRoot,
  {
    readConfiguredPath = readConfiguredGitHooksPath,
    readFileStatus = readExecutableFileStatus,
  } = {}
) {
  const root = path.resolve(projectRoot || process.cwd())
  const configuredPath = String(readConfiguredPath(root) || '').trim()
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

function assertExactKeys(value, expected, field) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`${field} must be a plain object`)
  }
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (
    actual.length !== wanted.length ||
    actual.some((key, index) => key !== wanted[index])
  ) {
    throw new Error(`${field} contains unsupported fields`)
  }
  return value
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

function startFixedProcess(spec, spawnProcess = spawn) {
  const child = spawnProcess(spec.command, spec.args, {
    cwd: spec.cwd,
    env: spec.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (!Number.isSafeInteger(child?.pid) || child.pid < 1) {
    throw new Error('testing child pid is unavailable')
  }
  child.stdout?.resume?.()
  child.stderr?.resume?.()
  const completion = new Promise((resolve) => {
    let settled = false
    const finish = (code) => {
      if (settled) return
      settled = true
      resolve({ code: Number.isSafeInteger(code) ? code : null })
    }
    child.once?.('error', () => finish(null))
    child.once?.('close', (code) => finish(code))
  })
  return {
    pid: child.pid,
    completion,
    kill: () => child.kill?.(),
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
  readStructureHash,
  operationStore,
  processId = process.pid,
  processAlive = processIsAlive,
  randomOperationId = randomUUID,
  readRepositoryState = readRepositoryIdentity,
  resolveNodeRuntime = resolveProjectNodeRuntime,
  collectPlan = collectAffectedValidationPlan,
  readHookGovernance = readDevQaGitHookGovernance,
  readPressureReports = readDevPressureReports,
  readPressureSource = readCurrentPressureSource,
  launchProcess = (spec) => startFixedProcess(spec),
  now = () => new Date(),
} = {}) {
  const root = path.resolve(projectRoot || process.cwd())
  const store = operationStore || resolveDevTestingOperationStore(root)
  const active = new Map()

  function releaseLock(operation) {
    try {
      releaseDevQaExecutionLock(store, {
        kind: 'testing',
        profile: operation.action,
        operationId: operation.id,
      })
    } catch {
      // Preserve an unknown or foreign lock rather than deleting it.
    }
  }

  function markNotProven(operation, message) {
    if (!DEV_TESTING_OPERATION_ACTIVE_STATUSES.includes(operation.status)) {
      return operation
    }
    return transitionDevTestingOperation(store, operation.id, {
      status: 'not_proven',
      stage: 'finished',
      message,
      now: now().toISOString(),
    })
  }

  function recoverInterruptedOperation() {
    const lock = readDevQaExecutionLock(store)
    if (!lock || lock.kind !== 'testing') {
      if (!lock) {
        for (const operation of listDevTestingOperations(store, {
          limit: 1000,
        })) {
          if (
            DEV_TESTING_OPERATION_ACTIVE_STATUSES.includes(operation.status)
          ) {
            markNotProven(
              operation,
              '开发服务中断，验证结果无法证明，请重新运行'
            )
          }
        }
      }
      return null
    }
    let operation = null
    try {
      operation = readDevTestingOperation(store, lock.operationId)
    } catch (error) {
      if (
        error?.code === 'ENOENT' &&
        !processAlive(lock.ownerPid) &&
        (lock.childPid === null || !processAlive(lock.childPid))
      ) {
        releaseDevQaExecutionLock(store, lock)
      }
      return null
    }
    if (!DEV_TESTING_OPERATION_ACTIVE_STATUSES.includes(operation.status)) {
      releaseLock(operation)
      return null
    }
    if (
      processAlive(lock.ownerPid) ||
      (lock.childPid !== null && processAlive(lock.childPid))
    ) {
      return operation
    }
    const interrupted = markNotProven(
      operation,
      '开发服务或验证进程中断，结果无法证明，请重新运行'
    )
    releaseLock(interrupted)
    return interrupted
  }

  async function finishOperation(operation, code) {
    if (!active.has(operation.id)) return
    let current = readDevTestingOperation(store, operation.id)
    try {
      if (current.status === 'running') {
        current = transitionDevTestingOperation(store, operation.id, {
          status: 'running',
          stage: 'identity-check',
          message: '正在核对执行前后仓库身份',
          now: now().toISOString(),
        })
      }
      const repository = await readRepositoryState(root)
      if (!repositoryIdentitiesEqual(current.repository, repository)) {
        transitionDevTestingOperation(store, operation.id, {
          status: 'not_proven',
          stage: 'finished',
          message: '执行期间代码发生变化，结果无法证明，请在代码稳定后重试',
          exitCode: Number.isSafeInteger(code) ? code : null,
          now: now().toISOString(),
        })
        return
      }
      if (code === 0 && operation.action === CYCLE_ACTION) {
        try {
          await requireProductionModel(root, operation.proposalId, readStructureHash)
          const report = await verifyCycle(root, operation)
          if (!report.current)code = 1
        } catch { code = 1 }
      }
      if (code === 0 && operation.action.startsWith('pressure-')) {
        const evidence = readPressureReports(root, {
          id: `workbench-${operation.id}`,
        })
        if (
          evidence.report?.status !== 'passed' ||
          evidence.report?.profile !==
            operation.action.slice('pressure-'.length) ||
          evidence.report?.dataset?.dataScale !== operation.dataScale
        ) {
          code = 1
        }
      }
      if (code === 0 && operation.action === BUSINESS_CHAIN_RULE_ACTION) {
        try {
          const plan = planChainRuleCheck(operation.chainKey)
          const artifact = await createDevBusinessChainAuditService({ projectRoot: root }).artifact(
            businessChainRuleBatch(operation.id), 'test-results.json'
          )
          const value = JSON.parse(artifact.bytes.toString('utf8'))
          if (!inspectBusinessChainRuleResults(value, {
            chain: plan.chain,
            rules: plan.rules,
            repository,
          }).passed) code = 1
        } catch {
          code = 1
        }
      }
      if (code === 0 && operation.action === NAMED_WEB_RULE_ACTION) {
        try {
          const receipt = inspectNamedWebRuleReceipt(JSON.parse(readFileSync(path.join(root, namedWebRuleReportPath(operation.id)), 'utf8')), operation.testId, operation.id)
          if (receipt.result.status !== 'passed' || !repositoryIdentitiesEqual(receipt.repositoryBefore, repository) ||
            !repositoryIdentitiesEqual(receipt.repositoryAfter, repository)) code = 1
        } catch { code = 1 }
      }
      if (code === 0) {
        transitionDevTestingOperation(store, operation.id, {
          status: 'completed',
          stage: 'finished',
          message: ACTION_MESSAGES[operation.action].passed,
          outcome: 'passed',
          exitCode: 0,
          now: now().toISOString(),
        })
        return
      }
      if (operation.action === 'role-access' && code === 2) {
        transitionDevTestingOperation(store, operation.id, {
          status: 'blocked',
          stage: 'finished',
          message: ACTION_MESSAGES['role-access'].blocked,
          outcome: 'blocked',
          exitCode: 2,
          now: now().toISOString(),
        })
        return
      }
      transitionDevTestingOperation(store, operation.id, {
        status: 'failed',
        stage: 'finished',
        message: ACTION_MESSAGES[operation.action].failed,
        exitCode: Number.isSafeInteger(code) ? code : null,
        now: now().toISOString(),
      })
    } catch {
      const persisted = readDevTestingOperation(store, operation.id)
      if (DEV_TESTING_OPERATION_ACTIVE_STATUSES.includes(persisted.status)) {
        markNotProven(persisted, '验证终态读回失败，结果无法证明，请重新运行')
      }
    } finally {
      active.delete(operation.id)
      releaseLock(operation)
    }
  }

  function launchOperation(operation) {
    let processHandle
    try {
      const nodeRuntime = resolveNodeRuntime(root)
      const spec = buildDevQaTestingCommand({
        action: operation.action,
        dataScale: operation.dataScale,
        chainKey: operation.chainKey,
        testId: operation.testId,
        proposalId: operation.proposalId,
        nodeRuntime,
        operationId: operation.id,
        projectRoot: root,
      })
      processHandle = launchProcess(spec)
      if (!Number.isSafeInteger(processHandle?.pid) || processHandle.pid < 1) {
        throw new Error('testing child pid is unavailable')
      }
      attachDevQaExecutionChild(store, {
        kind: 'testing',
        profile: operation.action,
        operationId: operation.id,
        childPid: processHandle.pid,
      })
      operation = transitionDevTestingOperation(store, operation.id, {
        status: 'running',
        stage: 'running',
        message: ACTION_MESSAGES[operation.action].running,
        now: now().toISOString(),
      })
    } catch {
      try {
        processHandle?.kill?.()
      } catch {
        // The startup failure remains terminal.
      }
      operation = transitionDevTestingOperation(store, operation.id, {
        status: 'failed',
        stage: 'finished',
        message: '固定验证任务启动失败',
        now: now().toISOString(),
      })
      releaseLock(operation)
      return operation
    }
    active.set(operation.id, processHandle)
    Promise.resolve(processHandle.completion)
      .then(({ code }) => finishOperation(operation, code))
      .catch(() => finishOperation(operation, null))
    return operation
  }

  async function start(action, payload) {
    recoverInterruptedOperation()
    const existing = readDevTestingOperationByIdempotencyKey(
      store,
      payload.idempotencyKey
    )
    if (existing) {
      if (
        existing.action !== action ||
        existing.dataScale !== payload.dataScale ||
        existing.chainKey !== payload.chainKey || existing.testId !== payload.testId || existing.proposalId !== payload.proposalId
      )
        { throw new Error('testing idempotency intent mismatch') }
      return {
        kind: 'plush.dev-qa-testing-action-result',
        action,
        reused: true,
        operation: publicOperation(existing),
      }
    }
    if (readDevQaExecutionLock(store)) {
      const error = new Error('another DEV QA operation is running')
      error.code = 'DEV_QA_EXECUTION_LOCKED'
      throw error
    }
    const operationId = randomOperationId()
    acquireDevQaExecutionLock(store, {
      kind: 'testing',
      profile: action,
      operationId,
      ownerPid: processId,
      now: now().toISOString(),
    })
    let operation
    try {
      const repository = await readRepositoryState(root)
      operation = createOrReuseDevTestingOperation(store, {
        action,
        idempotencyKey: payload.idempotencyKey,
        dataScale: payload.dataScale,
        chainKey: payload.chainKey,
        testId: payload.testId,
        proposalId: payload.proposalId,
        repository,
        operationId,
        now: now().toISOString(),
      }).operation
      operation = launchOperation(operation)
    } catch (error) {
      try {
        releaseDevQaExecutionLock(store, {
          kind: 'testing',
          profile: action,
          operationId,
        })
      } catch {
        // Preserve a mismatched lock.
      }
      throw error
    }
    return {
      kind: 'plush.dev-qa-testing-action-result',
      action,
      reused: false,
      operation: publicOperation(operation),
    }
  }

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
    summary() {
      recoverInterruptedOperation()
      const operations = listDevTestingOperations(store, { limit: 1000 })
      return {
        kind: 'plush.dev-qa-testing-summary',
        busy: busyProjection(readDevQaExecutionLock(store)),
        hooks: readHookGovernance(root),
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
      recoverInterruptedOperation()
      const op = readDevTestingOperation(store, operationId)
      if (op?.action !== CYCLE_ACTION || op.proposalId !== proposalId) throw new Error('unknown trial')
      return op
    },
    async startCycle(value) {
      const { action, payload } = validateDevQaTestingAction(value)
      if (action !== CYCLE_ACTION) throw new Error('invalid cycle action')
      await requireProductionModel(root, payload.proposalId, readStructureHash)
      return start(action, payload)
    },
    readOperation(operationId) {
      recoverInterruptedOperation()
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
    async act(value) {
      const action = validateDevQaTestingAction(value)
      if (action.action === CYCLE_ACTION) throw new Error('local trial required')
      return start(action.action, action.payload)
    },
  }
}

function sendJson(response, statusCode, payload, headers = {}) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value)
  }
  response.end(`${JSON.stringify(payload)}\n`)
}

export function createDevQaTestingMiddleware({
  projectRoot,
  readStructureHash,
  loadProjectMap = () => import('./devQaTestingProcessMap.mjs'),
  localWorkbench = false,
  service,
  roundService,
  csrfToken = randomBytes(32).toString('base64url'),
} = {}) {
  const testingService = service || createDevQaTestingService({ projectRoot, readStructureHash })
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
    if (!isDevWorkbenchRequest(request)) {
      sendJson(response, 403, {
        status: 'failed',
        message: '开发工具只允许通过当前开发服务的本机或内网地址访问',
      })
      return
    }
    if (requestPath === FLOW_API || requestPath.startsWith(`${FLOW_API}/`)) return flowHandler(request, response, requestUrl)
    if (requestPath === DEV_TESTING_PROJECT_MAP_API) {
      if (request.method !== 'GET') {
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
      if (request.method === 'GET' && !requestUrl.search && requestPath === DEV_QA_TESTING_ROUNDS) {
        sendJson(response, 200, { rounds: rounds.list() })
        return
      }
      if (request.method === 'GET' && !requestUrl.search && roundMatch) {
        const [, id, evidence] = roundMatch
        sendJson(response, 200, evidence ? { receipts: await rounds.evidence(id) } : { round: rounds.read(id) })
        return
      }
      if (
        request.method === 'GET' &&
        requestPath === DEV_QA_TESTING_SESSION_API_PATH
      ) {
        sendJson(response, 200, {
          kind: 'plush.dev-qa-testing-session',
          apiPath: DEV_QA_TESTING_API_PATH,
          csrfToken,
        })
        return
      }
      if (
        request.method === 'GET' &&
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
        request.method === 'GET' &&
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
      if (request.method === 'GET' && operationMatch) {
        sendJson(response, 200, {
          kind: 'plush.dev-qa-testing-operation-result',
          operation: testingService.readOperation(operationMatch[1]),
        })
        return
      }
      if (
        request.method === 'POST' &&
        requestPath === DEV_QA_TESTING_ACTION_API_PATH
      ) {
        if (
          !isSameOriginRequest(request) ||
          request.headers?.['x-csrf-token'] !== csrfToken ||
          !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(
            String(request.headers?.['content-type'] || '')
          )
        ) {
          sendJson(response, 403, {
            status: 'failed',
            message: '请求来源或会话校验失败',
          })
          return
        }
        if (requestUrl.search) {
          throw new Error('testing action query is unsupported')
        }
        const intent = validateDevQaTestingAction(await readJsonBody(request, {
          maxBytes: MAX_QA_TESTING_REQUEST_BYTES, label: 'testing request',
        }))
        if (intent.action === CYCLE_ACTION && !isLocalWorkbenchRequest(request, localWorkbench)) {
          sendJson(response, 403, { status: 'failed', message: '此验收仅支持本机独立控制台' })
          return
        }
        sendJson(response, 202, intent.action === CYCLE_ACTION ? await testingService.startCycle(intent) : await testingService.act(intent))
        return
      }
      if (request.method === 'GET' && requestPath === DEV_QA_TESTING_API_PATH) {
        if (requestUrl.search) {
          throw new Error('testing summary query is unsupported')
        }
        sendJson(response, 200, testingService.summary())
        return
      }
      const allow =
        requestPath === DEV_QA_TESTING_ACTION_API_PATH ? 'POST' : 'GET'
      sendJson(
        response,
        405,
        { status: 'failed', message: '该开发接口不支持当前请求方法' },
        { Allow: allow }
      )
    } catch (error) {
      if (error instanceof VerificationRoundError) {
        sendJson(response, error.status, { status: 'failed', message: error.message })
        return
      }
      if (error?.code === 'DEV_QA_EXECUTION_LOCKED') {
        sendJson(response, 409, {
          status: 'blocked',
          message: '已有本地验证或覆盖采集正在运行',
        })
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
