import {
  normalizePurchaseInboundRecoveryEvidence,
  normalizePurchaseInboundReplayEvidence,
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
  purchaseInboundRecoverySteps,
  purchaseInboundReplaySteps,
} from '../../../../scripts/qa/lib/purchase-inbound-replay-evidence.mjs'
import { BUSINESS_RULES, businessTestKey } from '../../../../scripts/qa/lib/business-rule-catalog.mjs'
import { chainAuditArtifactURL } from './devBusinessChainAudit.mjs'
import { readChainVerificationBatch } from './devBusinessChainVerification.mjs'
import { DEV_DOCS_ROUTE } from './devRoutes.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'

const inboundRule = BUSINESS_RULES.find((rule) => rule.id === 'purchase-inbound')
const INBOUND_MODULES = Object.freeze(['purchase', 'inventory'])
const PURCHASE_CASE_PLAN_KEY = 'plush.dev-testing.purchase-case-plan.v1'
export const PURCHASE_INBOUND_SPLIT_QUANTITIES = Object.freeze([4, 6])
const [FIRST_SPLIT_QUANTITY, SECOND_SPLIT_QUANTITY] = PURCHASE_INBOUND_SPLIT_QUANTITIES

function namedCheck(key, title, level, concern, testName, expected, modules = INBOUND_MODULES) {
  const test = inboundRule.tests.find(({ name }) => name === testName)
  if (!test) throw new Error('采购入库检查未关联具名测试')
  return { key, title, modules, level, concern, mode: 'automated', regression: true, test, expected }
}

export const PURCHASE_INBOUND_CHECKS = Object.freeze([
  namedCheck('warehouse-access', '越仓确认应被拒绝', 'integration', 'permission', 'TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback', '确认范围外或混合仓库的入库单应被拒绝，库存流水保持原值。'),
  namedCheck('partial', '部分合格时只入库合格行', 'integration', 'quality', 'TestPurchaseReceiptMixedQualityPostsOnlyPassedLinesAndSettlesIndependently', inboundRule.standard),
  {
    key: 'replay',
    title: '两次确认只入账一次',
    modules: INBOUND_MODULES,
    level: 'integration',
    concern: 'duplicate',
    mode: 'automated',
    regression: true,
    expected: '首次确认后，重放同一确认请求，批次库存、流水与业务事实快照保持一致。',
  },
  {
    key: 'response-recovery',
    title: '入库已提交但浏览器没收到响应',
    modules: INBOUND_MODULES,
    level: 'endToEnd',
    concern: 'recovery',
    mode: 'automated',
    regression: true,
    precondition: '单行数量为 10，已检验合格，原单可确认，批次库存和流水均为零。',
    action: '仓库确认入库。后端成功后模拟丢失浏览器响应，再重新打开同一张入库单。',
    expected: '页面显示原单已过账，原明细已入库。隔离数据库读回库存数量为 10，且只有 1 笔关联原单的入库流水。',
  },
  namedCheck('rollback', '入库途中失败后回滚', 'integration', 'recovery', 'TestPurchaseReceiptReadyLinesRollbackTogetherAndRetry', '第二行写入失败后，原单仍为草稿且无入库流水。解除故障后，各合格行只入库一次。'),
  {
    key: 'partial-readback',
    title: '分批入库后核对原单和流水',
    modules: INBOUND_MODULES,
    level: 'integration',
    concern: 'inventory',
    mode: 'manual',
    regression: false,
    precondition: `在测试环境准备一张有两条待检明细的采购入库草稿，数量分别为 ${FIRST_SPLIT_QUANTITY} 件和 ${SECOND_SPLIT_QUANTITY} 件。`,
    action: `先检验并确认 ${FIRST_SPLIT_QUANTITY} 件入库，再检验并确认 ${SECOND_SPLIT_QUANTITY} 件入库。每次确认后核对原单明细和库存流水。`,
    expected: `第一次新增 ${FIRST_SPLIT_QUANTITY} 件和一笔流水，第二次只新增后续 ${SECOND_SPLIT_QUANTITY} 件和一笔流水。两笔流水分别对应原单的两条明细。`,
  },
  namedCheck('recognition', '仓库入库任务识别', 'unit', 'quality', 'purchaseInboundFlow: recognizes server tasks without exposing client task builders', '识别后端登记的来料质检和仓库入库任务，页面按登记结果显示。', ['purchase']),
  {
    key: 'posting',
    title: '仓库页面确认后可查实际入库',
    modules: ['inventory', 'purchase'],
    level: 'endToEnd',
    concern: 'inventory',
    mode: 'automated',
    regression: true,
    expected: '仓库对合格且未入库的明细执行确认后，读回正式入库状态及库存。',
  },
  {
    key: 'acceptance',
    title: '岗位验收：核对入库单及库存',
    modules: INBOUND_MODULES,
    level: 'endToEnd',
    concern: 'inventory',
    mode: 'manual',
regression: false,
    expected: '按验收清单核对采购来源、材料、数量、仓库、批次和确认后的库存更新。',
    document: `${DEV_DOCS_ROUTE}?${new URLSearchParams({ path: 'docs/customers/yoyoosun/试用人员全页面手工验收清单.md' })}#桌面-12-采购入库`,
  },
  namedCheck('payable-source', '采购入库收口后可生成应付草稿', 'integration', 'payable', 'TestPurchaseReceiptPendingLineCanPassAndPostAfterPartialInbound', '入库未收口时拒绝生成应付草稿。后续合格明细确认入库、收口后，可以生成应付草稿。', ['finance', 'purchase']),
])

export const PURCHASE_CHECK_FILTERS = Object.freeze([
  { field: 'level', label: '测试层级', values: { unit: '单元测试', integration: '集成测试', endToEnd: '端到端测试' } },
  { field: 'concern', label: '关注问题', values: { permission: '权限', quality: '合格状态与任务', duplicate: '重复入账', recovery: '失败恢复', inventory: '库存一致性', payable: '应付来源' } },
  { field: 'mode', label: '执行方式', values: { automated: '自动化', manual: '手工' } },
  { field: 'regression', label: '是否回归', values: { yes: '是', no: '否' } },
  { field: 'status', label: '执行结果', values: { passed: '通过', failed: '失败', blocked: '受阻', skipped: '已跳过', missing: '未验证', manual: '待手测' } },
])

export const PURCHASE_CASE_MODULES = Object.freeze({ purchase: '采购', inventory: '库存', finance: '财务' })
export const PURCHASE_CASE_LIBRARY_FILTERS = Object.freeze([
  { field: 'module', label: '模块', values: PURCHASE_CASE_MODULES },
  ...PURCHASE_CHECK_FILTERS.filter(({ field }) => field !== 'status'),
])

export const purchaseCheckParam = (field) => `inbound-${field}`
export const purchaseCaseLibraryParam = (field) => `case-library-${field}`

function readCheckFilters(params, definitions, getParam) {
  return Object.fromEntries(definitions.map(({ field, values }) => {
    const keys = params.getAll(getParam(field))
    return [field, keys.length === 1 && Object.hasOwn(values, keys[0]) ? keys[0] : '']
  }))
}

export function readPurchaseCheckFilters(params) {
  return readCheckFilters(params, PURCHASE_CHECK_FILTERS, purchaseCheckParam)
}

export function readPurchaseCaseLibraryFilters(params) {
  return readCheckFilters(params, PURCHASE_CASE_LIBRARY_FILTERS, purchaseCaseLibraryParam)
}

export function filterPurchaseChecks(rows, filters) {
  return rows.filter((row) => PURCHASE_CHECK_FILTERS.every(({ field }) => {
    const value = field === 'regression' ? (row.regression ? 'yes' : 'no') : row[field]
    return !filters[field] || filters[field] === value
  }))
}

export function filterPurchaseCaseLibrary(filters) {
  return filterPurchaseChecks(PURCHASE_INBOUND_CHECKS, filters)
    .filter(({ modules }) => !filters.module || modules.includes(filters.module))
}

export function normalizePurchaseCasePlan(value) {
  const selected = new Set(Array.isArray(value?.selected) ? value.selected : [])
  const draft = new Set(Array.isArray(value?.draft) ? value.draft : [])
  const keys = PURCHASE_INBOUND_CHECKS.map(({ key }) => key)
  return {
    selected: keys.filter((key) => selected.has(key)),
    draft: keys.filter((key) => !selected.has(key) && draft.has(key)),
  }
}

export function readPurchaseCasePlan(storage) {
  try {
    const value = (storage ?? globalThis.sessionStorage)?.getItem(PURCHASE_CASE_PLAN_KEY)
    return normalizePurchaseCasePlan(JSON.parse(value ?? 'null'))
  } catch {
    return normalizePurchaseCasePlan(null)
  }
}

export function savePurchaseCasePlan(plan, storage) {
  try {
    (storage ?? globalThis.sessionStorage)?.setItem(PURCHASE_CASE_PLAN_KEY, JSON.stringify(normalizePurchaseCasePlan(plan)))
  } catch {
    // The current page retains the plan when browser storage is unavailable.
  }
}

export function buildPurchaseInboundReplaySequence(evidence) {
  const lines = [
    'sequenceDiagram',
    'participant Page@{ "type": "boundary" } as 仓库页面',
    'participant API as 后端',
    'participant Runner as 验证脚本',
    'participant Ledger@{ "type": "collections" } as 库存账',
  ]
  const stockLabel = ({ quantity, transactions }) => `库存 ${quantity} 件，流水 ${transactions} 笔`

  if (evidence.firstRequestID) {
    lines.push('Page->>API: 首次确认', 'API-->>Page: 返回成功')
  } else {
    lines.push('Note over Page,API: 首次请求未取得关联编号')
  }
  lines.push('Runner->>Ledger: 首次确认后读回', `Ledger-->>Runner: ${stockLabel(evidence.initial)}`)

  if (!evidence.replayStarted) {
    lines.push('Note over API,Runner: 再次确认未执行')
  } else if (!evidence.replayRequestID) {
    lines.push('Note over API,Runner: 已尝试再次确认，未取得请求编号')
  } else {
    lines.push('Runner->>API: 再次确认同一入库单')
    if (evidence.replayCode === null) lines.push('Note over API,Runner: 未取得返回结果')
    else lines.push(`API-->>Runner: 业务返回码 ${evidence.replayCode}`)
  }

  if (evidence.after) {
    lines.push('Runner->>Ledger: 再次确认后读回', `Ledger-->>Runner: ${stockLabel(evidence.after)}`)
  } else if (evidence.replayCode === 0) {
    lines.push('Note over Runner,Ledger: 未取得重放后的库存读回')
  }
  return lines.join('\n')
}

export async function readPurchaseCheckBatch(batch, { signal, fetchImpl = globalThis.fetch } = {}) {
  const result = await readChainVerificationBatch({
    batch, chain: { key: PURCHASE_INBOUND_CHAIN }, signal, fetchImpl,
  })
  const sources = [
    { key: 'replay', file: PURCHASE_INBOUND_REPLAY_FILE, label: '重复确认', normalize: normalizePurchaseInboundReplayEvidence },
    { key: 'recovery', file: PURCHASE_INBOUND_RECOVERY_FILE, label: '响应丢失恢复', normalize: normalizePurchaseInboundRecoveryEvidence },
  ].filter(({ file }) => result.audit.files.some(({ path }) => path === file))
  const evidence = await Promise.all(sources.map(async ({ key, file, label, normalize }) => {
    try {
      const value = normalize(await requestWorkbenchJson(fetchImpl, chainAuditArtifactURL(batch, file), {
        method: 'GET', signal,
      }))
      if (value.repository.commit !== result.audit.report.scope.sourceCommit) throw new Error('采购入库来源不匹配')
      return [key, value]
    } catch {
      signal?.throwIfAborted()
      return [`${key}Error`, `${label}的执行证据读取失败。`]
    }
  }))
  return { ...result, ...Object.fromEntries(evidence) }
}

function completedCase(check, steps, evidence, current) {
  const status = steps.every((step) => step.status === 'passed')
    ? 'passed'
    : steps.some((step) => step.status === 'failed') ? 'failed' : 'blocked'
  return {
    ...check,
    steps,
    status,
    current: evidence.repository.commit === current?.commit && evidence.repository.fingerprint === current?.fingerprint,
  }
}

export function buildPurchaseCheckRows(batch = null) {
  const named = new Map((batch?.ruleResult?.tests || []).map((test) => [test.id, test]))
  const posting = batch?.audit?.report.chains.find(({ key }) => key === PURCHASE_INBOUND_CHAIN)
    ?.steps.find(({ key }) => key === PURCHASE_INBOUND_STEP)
  const current = batch?.audit?.currentRepository
  return PURCHASE_INBOUND_CHECKS.map((check) => {
    const result = check.test ? named.get(businessTestKey(check.test)) : null
    if (result) return { ...check, status: result.status, counts: result.counts, current: batch.ruleResult.current }
    if (check.key === 'replay' && batch?.replay) {
      return completedCase(check, purchaseInboundReplaySteps(batch.replay), batch.replay, current)
    }
    if (check.key === 'response-recovery' && batch?.recovery) {
      return completedCase(check, purchaseInboundRecoverySteps(batch.recovery), batch.recovery, current)
    }
    if (check.key === 'posting' && batch?.replay) {
      const [initial] = purchaseInboundReplaySteps(batch.replay)
      return completedCase(check, [initial], batch.replay, current)
    }
    if (check.key === 'posting' && posting?.status === 'passed'
      && posting.evidence?.some(({ path }) => path === 'browser-report.json')
      && batch.audit.files.some(({ path }) => path === 'browser-report.json')) {
      return { ...check, status: posting.status, observed: posting.observed }
    }
    return { ...check, status: check.mode === 'manual' ? 'manual' : 'missing' }
  })
}
