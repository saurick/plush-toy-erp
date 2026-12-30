import { createHash } from 'node:crypto'
import { existsSync, globSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import baselines from './document-baselines.json' with { type: 'json' }
import { rpcDocumentationParts } from '../lib/rpc-contract-review.mjs'
import { findBrokenLocalMarkdownLinks } from '../qa/lib/markdown-links.mjs'
import { extractMarkdownHeadings } from '../../web/src/common/components/markdown/anchors.mjs'
import { renderBusinessHandbookMarkdown } from '../../web/src/erp/config/businessHandbook.mjs'
import { BUSINESS_HANDBOOK_OPERATIONS } from '../../web/src/erp/config/businessHandbookOperations.mjs'
import { isWorkbenchDocumentPath } from './workbench-documents.mjs'

export const SYNC_RECEIPT = 'output/qa/document-sync/verified.json'
const handbook = 'docs/manuals/业务使用手册.md'
const api = 'server/docs/api.md'
const dictionary = 'server/docs/database/'
const receiptRules = 'docs/business/warehouse/仓库与品质业务.md'

// 这些章节还依赖正文链接之外的正式来源，不能只检查链接是否可达。
export const documentReviews = {
  [receiptRules]: {
    anchor: 'receipt-decision',
    sources: [
      'server/internal/biz/quality_inspection.go', 'server/internal/data/quality_inspection_repo.go',
      'server/internal/data/testdata/receipt-gates.json', 'server/internal/biz/workflow_task_catalog.json',
      'web/src/dev-workbench/config/devDecisionDefinitions.mjs',
    ],
  },
  'docs/architecture/业务节点驱动规范.md': {
    anchor: 'node-input-execution-output',
    sources: [
      'server/internal/biz/purchase_receipt_access.go', 'server/internal/biz/inventory_process_command.go',
      'server/internal/biz/quality_inspection.go', 'server/internal/service/jsonrpc_purchase_receipt.go',
    ],
  },
  'docs/business/roles/角色权限矩阵.md': {
    anchor: '权限与菜单真源',
    sources: ['server/internal/biz/rbac.go', 'server/internal/biz/source_action_permission.go'],
  },
  'docs/engineering/跨层公共契约与生成规范.md': {
    anchor: '接口目录与字段提取',
    sources: ['scripts/gen-public-contracts.mjs', 'server/cmd/public-contracts/rpc_shapes.go'],
  },
  'docs/engineering/模块实施治理.md': {
    anchor: 'flow-explorer-canvas',
    sources: [
      'web/src/dev-workbench/components/flow-state/BusinessChainDesignCanvas.jsx',
      'web/src/dev-workbench/config/devNodeTaskPackage.mjs',
      'web/src/dev-workbench/config/devNodeArchive.mjs',
      'web/src/dev-workbench/config/devFulfillmentChain.mjs',
    ],
  },
  'docs/engineering/前端实现与交互约定.md': {
    anchor: 'business-source-navigation',
    sources: [
      'web/src/erp/pages/PurchaseOrdersPage.jsx',
      'web/src/erp/components/business-visualizations/PurchaseFollowupPanel.jsx',
      'web/src/erp/components/business-list/useBusinessListStickyHeader.js',
      'web/src/erp/hooks/usePurchaseFollowups.js',
      'web/src/erp/components/business-list/BusinessSourceDocument.jsx',
      'web/src/common/hooks/useAppendPages.js',
    ],
  },
  'docs/business/finance/财务业务与核销.md': {
    anchor: 'monthly-cost-trial',
    sources: [
      'web/src/erp/utils/productionCost.mjs',
      'web/src/erp/pages/ProductionMonthlyCostPage.jsx',
      'web/src/erp/components/finance/MonthlyCostTrialProvider.jsx',
      'server/internal/data/operational_fact_finance_payment_repo.go',
      'server/internal/service/jsonrpc_operational_fact_finance_payment.go',
    ],
  },
  'docs/design/可视化表达规范.md': {
    anchor: 'rendering-sources',
    sources: [
      'web/vite.docs.mjs', 'web/src/dev-workbench/config/devDocs.mjs', 'web/src/dev-workbench/pages/DevDocsPage.jsx',
      'web/src/dev-workbench/config/devFulfillmentChain.mjs',
      'web/src/dev-workbench/components/flow-state/FulfillmentChainCanvas.jsx',
      'web/src/dev-workbench/components/flow-state/fulfillmentChain.css',
    ],
  },
}

const digest = (data) => createHash('sha256').update(data).digest('hex')
export const isRegular = (file) => existsSync(file) && realpathSync(file) === file && statSync(file).isFile()
const read = (file) => readFileSync(file, 'utf8')

// 只在本机保留耗时的生成器核对结果。静态构建缺少同版依据时只显示检查范围。
const inputs = {
  api: [
    'server/cmd/public-contracts/**/*.{go,json}', 'server/internal/*/*.{go,json}', 'server/internal/core/**/*.{go,json}',
    'server/api/jsonrpc/**/*', 'scripts/gen-public-contracts.mjs', 'scripts/lib/rpc-contract-review.mjs',
    'web/src/common/consts/*.generated.mjs', 'web/src/dev-workbench/config/rpcInspection.generated.mjs',
    'web/src/dev-workbench/erp-preview/unitExamples.generated.mjs',
    'server/go.{mod,sum}', api,
  ],
  dictionary: [
    'server/cmd/schema-doc/*.go', 'server/internal/data/model/{schema,ent/migrate}/*.go',
    'server/docs/database/*.{md,json}', 'server/go.{mod,sum}',
  ],
}

export function generatorUses(group, file) {
  return inputs[group].some((pattern) => path.matchesGlob(file, pattern))
}

export function generatorFingerprint(root, group, watch = () => {}) {
  const files = globSync(inputs[group], { cwd: root, withFileTypes: true })
  const hashes = []
  const outputs = []
  for (const entry of files) {
    const file = path.join(entry.parentPath, entry.name)
    if (entry.isSymbolicLink()) return null
    if (!entry.isFile()) continue
    if (!isRegular(file)) return null
    const name = path.relative(root, file)
    watch(file)
    if (name === api) {
      const { before, generated, after } = rpcDocumentationParts(read(file))
      hashes.push([name, digest(JSON.stringify([before, after]))])
      outputs.push([name, digest(generated)])
    } else if (name.startsWith(dictionary) && name.endsWith('.md')) {
      outputs.push([name, digest(readFileSync(file))])
    } else {
      hashes.push([name, digest(readFileSync(file))])
    }
  }
  if (!hashes.length || !outputs.length) return null
  const signature = (entries) => digest(JSON.stringify(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
  return { inputs: signature(hashes), outputs: signature(outputs) }
}

export function readVerification(root, watch = () => {}) {
  const file = path.join(root, SYNC_RECEIPT)
  watch(file)
  try {
    if (!isRegular(file) || statSync(file).size > 2048) return null
    const report = JSON.parse(read(file))
    return report?.format === 'plush.document-sync.v1' ? report : null
  } catch {
    return null
  }
}

function sectionText(source, anchor) {
  if (!anchor) return { section: '' }
  const headings = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6], { includeSourceLine: true })
  const current = headings.filter((h) => h.id === anchor || h.aliases.includes(anchor))
  if (current.length !== 1) return null
  const heading = current[0]
  const next = headings.find((h) => h.sourceLine > heading.sourceLine && h.level <= heading.level)
  const section = source.split(/\r?\n/u).slice(heading.sourceLine, next?.sourceLine).join('\n').trim()
  return { section, heading: heading.title.split(' / ')[0] }
}

// 普通文字、示例代码、目录链接和外部路径都不是可追踪的代码来源。
const codeTarget = /^(?:web\/(?:src|scripts)|server\/(?:cmd|internal)|scripts)\/(?:(?!(?:private|node_modules|tmp|output|raw-source-files)\/)[\w-]+\/)*[\w-][\w.-]*\.(?:go|js|jsx|mjs|ts|tsx|py|sh|css|scss)$/u

export function checkReview(root, source, contract, watch = () => {}) {
  const scope = sectionText(source, contract.anchor)
  if (!scope) return { state: 'blocked', reason: 'chapter' }
  const hashes = []
  const sources = [...new Set(contract.sources)].sort()
  for (const relative of sources) {
    const file = path.resolve(root, relative)
    if (!file.startsWith(root + path.sep)) return { state: 'blocked', reason: 'reference' }
    watch(file)
    if (!isRegular(file)) return { state: 'blocked', reason: 'reference', missing: relative }
    hashes.push([relative, digest(readFileSync(file))])
  }
  const fingerprint = digest(JSON.stringify([contract.anchor, scope.section, hashes]))
  const same = fingerprint === contract.reviewed
  return {
    state: same ? 'unchanged' : 'review',
    reason: same ? 'baseline' : contract.reviewed ? 'changed' : 'new',
    anchor: contract.anchor,
    heading: scope.heading,
    sources,
    fingerprint,
  }
}

export function createDocumentInspector({ root, approved, verification, watch = () => {} }) {
  const fingerprints = new Map()
  const anchors = new Map()
  function checkGenerated(group) {
    const previous = verification?.[group]
    const valid = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
    if (!['passed', 'failed'].includes(previous?.status) || !valid(previous.inputs) || !valid(previous.outputs)) {
      return { state: 'unverified', reason: group }
    }
    if (!fingerprints.has(group)) fingerprints.set(group, generatorFingerprint(root, group, watch))
    const actual = fingerprints.get(group)
    if (!actual) return { state: 'unverified', reason: group }
    if (previous.inputs !== actual.inputs) return { state: 'review', reason: group }
    if (previous.status === 'failed') {
      if (previous.outputs !== actual.outputs) return { state: 'review', reason: group }
      return { state: 'blocked', reason: 'failed' }
    }
    if (previous.outputs !== actual.outputs) return { state: 'blocked', reason: 'output' }
    return { state: 'verified', reason: group }
  }

  function check(file, source, linked) {
    if (file === handbook) {
      if (source !== renderBusinessHandbookMarkdown()) return { state: 'blocked', reason: 'manual' }
      const sources = Object.values(BUSINESS_HANDBOOK_OPERATIONS).flatMap((section) => section.sources)
      if (sources.some((relative) => !relative.startsWith('web/src/') || !codeTarget.test(relative))) {
        return { state: 'blocked', reason: 'reference' }
      }
      const checked = checkReview(root, source, { sources, reviewed: baselines[file] }, watch)
      if (checked.state !== 'unchanged') return checked
      return { ...checked, state: 'verified', reason: 'manual' }
    }
    if (file === api) {
      try {
        if (!rpcDocumentationParts(source).generated) return { state: 'blocked', reason: 'markers' }
      } catch {
        return { state: 'blocked', reason: 'markers' }
      }
      return checkGenerated('api')
    }
    if (file.startsWith(dictionary)) {
      if (!source.startsWith('<!-- Code generated by go run ./cmd/schema-doc --write; DO NOT EDIT. -->')) {
        return { state: 'blocked', reason: 'markers' }
      }
      return checkGenerated('dictionary')
    }
    const binding = documentReviews[file]
    const sources = [...(binding?.sources ?? []), ...linked]
    if (sources.length) return checkReview(root, source, { anchor: binding?.anchor, sources, reviewed: baselines[file] }, watch)
    if (baselines[file]) return { state: 'review', reason: 'removed' }
    return { state: 'unbound', reason: 'author' }
  }

  return (file, source) => {
    if (!approved.has(file) || !isWorkbenchDocumentPath(file)) throw new Error('文档未获准读取')
    const kind = file === api ? 'mixed' : file === handbook || file.startsWith(dictionary) ? 'generated' : 'authored'
    const filename = path.join(root, file)
    if (!isRegular(filename)) return { kind, state: 'blocked', reason: 'reference' }
    let invalidLink = false
    const linked = new Set()
    const broken = findBrokenLocalMarkdownLinks({
      rootDir: root, sourceFiles: [file], anchorIdsByFile: anchors,
      inspectTarget(relative) {
        if (kind === 'authored' && codeTarget.test(relative)) linked.add(relative)
        // 目录只读取准入清单中的正文，其他链接交给完整仓库的文档检查。
        if (!isWorkbenchDocumentPath(relative)) return false
        if (!approved.has(relative)) {
          invalidLink = true
          return false
        }
        const target = path.join(root, relative)
        watch(target)
        if (isRegular(target)) return true
        invalidLink = true
        return false
      },
    })
    if (invalidLink || broken.length) return { kind, state: 'blocked', reason: 'link', broken }
    const result = check(file, source, linked)
    if (source !== read(filename)) return { kind, state: 'unverified', reason: 'changing' }
    return { kind, ...result }
  }
}

// 只交付阅读所需的信息。来源路径、校验摘要和诊断只留在本机检查结果。
export function publicDocumentStatus({ kind, state, reason, heading, anchor }) {
  return { kind, state, reason, heading, anchor }
}
