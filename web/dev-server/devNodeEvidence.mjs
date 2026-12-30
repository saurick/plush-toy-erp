import { execFile } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { parse } from '@babel/parser'
import { readThroughCache } from './devReadCache.mjs'
import { goDeclarations } from '../../scripts/qa/lib/model-go-sources.mjs'
import { verifyBusinessTests } from '../../scripts/qa/lib/business-test-symbols.mjs'
import { BUSINESS_RULES, businessTestKey } from '../../scripts/qa/lib/business-rule-catalog.mjs'
import { readRepositoryIdentity, repositoryIdentitiesEqual } from '../../scripts/qa/lib/repository-identity.mjs'
import { RpcInspection } from '../src/dev-workbench/config/rpcInspection.generated.mjs?model-calls'
import { composition } from '../src/dev-workbench/config/devModelIndex.mjs'
import { modelLibrary } from '../src/dev-workbench/config/devModelLibrary.mjs'
import { businessChainActionId } from '../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { buildRuntimeProcessSelection, DEV_FLOW_STATE_CATALOG as catalog } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { resolveNodeErpBinding } from '../src/dev-workbench/config/devModelErpBindings.mjs'
import { buildCustomerConfigDevOverview } from '../src/dev-workbench/config/devCustomerConfig.mjs'
import { buildCustomerConfigFieldRows } from '../src/dev-workbench/pages/customer-config/customerConfigFieldRows.mjs'
import { DEFAULT_DEV_CUSTOMER_SCOPE_KEY } from '../src/dev-workbench/config/devCustomerScope.mjs'
import { chainAuditStepKeysWithEvidence } from '../src/dev-workbench/config/devBusinessChainAudit.mjs'

const run = promisify(execFile)
const unique = (items) => [...new Set(items.filter(Boolean))]
const split = (result) => result.split('\0').filter(Boolean)
const rules = new Map(BUSINESS_RULES.map((rule) => [rule.id, rule]))
const validCommit = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u

// No HTTP input enters a command. A log hit is attributable only if the final trees differ.
export async function sourceChanges(root, baseline, head) {
  if (!validCommit.test(baseline) || !validCommit.test(head)) throw new Error('无完整提交身份')
  const git = async (...args) => (await run('git', ['-c', 'diff.autoRefreshIndex=false', ...args], {
    cwd: root,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
    maxBuffer: 16 * 1024 * 1024,
    timeout: 5000,
  })).stdout
  await git('merge-base', '--is-ancestor', baseline, head)
  const diff = (...args) => git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', ...args, '--')
  const committed = new Set(split(await diff(baseline, head)))
  const changes = new Map()
  if (committed.size) {
    const log = await git('log', '--full-history', '-m', '--no-ext-diff', '--no-textconv', '--no-renames', '--format=%x00%H%x00', '--name-only', '-z', `${baseline}..${head}`, '--')

    let commit
    for (const part of split(log)) {
      if (validCommit.test(part)) { commit = part.slice(0, 12); continue }
      const file = part.replace(/^\n/u, '')
      if (commit && committed.has(file) && !changes.has(file)) changes.set(file, commit)
    }
    if ([...committed].some((file) => !changes.has(file))) throw new Error('提交记录不全')
  }
  for (const output of [await diff('--cached', head), await diff(), await git('ls-files', '--others', '--exclude-standard', '-z')]) {
    for (const file of split(output)) changes.set(file, 'worktree-dirty')
  }
  return changes
}

function regular(root, file) {
  const absolute = path.resolve(root, file)
  if (!absolute.startsWith(root + path.sep) || realpathSync(absolute) !== absolute || !statSync(absolute).isFile()) {
    throw new Error('来源文件无效')
  }
  return absolute
}

// Read route declarations without executing the ERP router. Shared shells do not own a single action.
function desktopSources(root) {
  const modules = new Map()
  const routes = new Map()
  function visit(node) {
    if (!node?.type) return
    if (node.type === 'VariableDeclarator' && node.init?.callee?.name === 'lazyRoute') {
      const file = node.init.arguments[0]?.body?.source?.value
      if (/^\.\/pages\/[\w/-]+(?:\.jsx)?$/u.test(file)) modules.set(node.id.name, `web/src/erp/${file.slice(2)}${file.endsWith('.jsx') ? '' : '.jsx'}`)
    }
    if (node.type === 'JSXOpeningElement' && node.name.name === 'Route') {
      const attr = (key) => node.attributes.find((item) => item.name?.name === key)?.value
      const url = attr('path')?.value
      const component = attr('element')?.expression?.openingElement?.name.name
      if (url && component) routes.set(`/erp/${url}`, component)
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit)
      else if (child?.type) visit(child)
    }
  }
  for (const file of ['web/src/erp/businessPageComponents.mjs', 'web/src/erp/router.jsx']) {
    const { program } = parse(readFileSync(regular(root, file), 'utf8'), { sourceType: 'module', plugins: ['jsx'], createImportExpressions: true })
    for (const item of program.body) {
      if (item.type === 'FunctionDeclaration' && !['desktopPageRoutes', 'businessTaskRoutes'].includes(item.id?.name)) continue
      visit(item)
    }
  }
  return (url) => {
    const component = routes.get(url)
    const file = modules.get(component)
    if (!file) return null
    regular(root, file)
    return { file, shared: [...routes.values()].filter((value) => value === component).length > 1 }
  }
}

const dispatchers = Map.groupBy(Object.values(RpcInspection).flatMap((domain) => Object.values(domain)),
  (rpc) => rpc.entry?.path)

export function classifyReferences(refs, shared = new Set()) {
  const directImplementationRefs = []
  const sharedInfraRefs = []
  const verificationRefs = []
  for (const file of unique(refs)) {
    if (!/^(?:web|server)\/[\w./-]+$/u.test(file) || path.posix.normalize(file) !== file) continue
    if (/(?:_test\.go|\.test\.m?js)$/u.test(file)) verificationRefs.push(file)
    else if (shared.has(file) || dispatchers.get(file)?.length > 1) sharedInfraRefs.push(file)
    else if (/^(?:server\/internal\/(?:biz|data|service)\/(?!model\/)[\w/-]+\.go|web\/src\/erp\/(?:pages|components|utils)\/[\w/-]+\.(?:jsx?|mjs))$/u.test(file)) directImplementationRefs.push(file)
    else sharedInfraRefs.push(file)
  }
  return { directImplementationRefs, sharedInfraRefs, verificationRefs }
}

function customerProjection(customerKey) {
  const overview = buildCustomerConfigDevOverview({ customerKey })
  if (overview.status !== 'ready') return () => ({ status: 'unmapped', differences: [] })
  const summary = overview.customerPackageSummary
  const selected = new Map(summary.runtimeProcessSelections.flatMap((item) => {
    const { canonicalProcessDefinition } = buildRuntimeProcessSelection(item, summary.customerKey, summary.sourcePath)
    return canonicalProcessDefinition ? [[canonicalProcessDefinition.key, item.processKey]] : []
  }))
  const rows = buildCustomerConfigFieldRows(overview).filter((row) => ['role', 'process'].includes(row.kind))
  return (node) => {
    const keys = new Set(node.roles.map((role) => `workPoolRoleOverrides.${role}`))
    const definitions = new Set([node.processNode?.definitionKey, ...node.steps.flatMap((step) =>
      (step.processNodeRefs || []).map((ref) => ref.processDefinitionKey))].filter(Boolean))
    for (const definition of definitions) {
      if (selected.has(definition)) keys.add(`runtimeProcessSelections.${selected.get(definition)}`)
    }
    const matched = rows.filter((row) => keys.has(row.key))
    const differences = matched.filter((row) => row.difference !== 'same').map(({ key, label, difference, defaultValue, value }) =>
      ({ key, label, difference, before: defaultValue ?? null, after: value ?? null }))
    return { status: differences.length ? 'changed' : matched.length ? 'same' : 'unmapped', differences }
  }
}

export function nodeFreshness({ status, batch, direct, verified, changed, definition, sameSource, mapped }) {
  if (!direct) return 'unmapped'
  if (!batch) return 'not_read'
  if (!status || status === 'not_run') return 'missing'
  if (status === 'failed' || status === 'blocked') return status
  if (status !== 'passed' || !verified) return 'unverified'
  if (changed) return 'stale'
  if (!mapped) return 'unmapped'
  return sameSource && definition === 'unchanged' ? 'passed' : 'unverified'
}

async function latestExecution(batches, read) {
  for (const item of batches) {
    if (item.status !== 'ready') continue
    const batch = await read(item.id)
    if (!batch || batch.files.some((file) => file.path === 'test-results.json')) continue
    if (batch.execution.status === 'verified') return { ...batch, id: item.id }
  }
  return null
}

// 每个服务实例持有自己的缓存。远程入口只读批次摘要，不能命中本机源码证据。
export function readNodeEvidence({ cache, refresh = false, ...options }) {
  if (!options.local || !cache) return loadNodeEvidence(options)
  const key = JSON.stringify([options.root, options.customerKey || DEFAULT_DEV_CUSTOMER_SCOPE_KEY])
  return readThroughCache(cache, key, 10_000, () => loadNodeEvidence(options), {
    version: options.index,
    force: refresh,
    cacheable: (result) => Boolean(result.nodes && (!result.commit || result.sourceDiffAvailable)),
  })
}

async function loadNodeEvidence({ root, local, list, read, index, customerKey = DEFAULT_DEV_CUSTOMER_SCOPE_KEY,
  identity = readRepositoryIdentity, compare = sourceChanges }) {
  const { batches } = await list()
  const batch = await latestExecution(batches, read)
  const commit = batch?.report.scope.sourceCommit
  const dirty = batch?.source?.dirty === true || batch?.report.repository?.dirty === true
  const summary = {
    batch: batch?.id ?? null,
    commit: commit ?? null,
    generatedAt: batch?.report.generatedAt ?? null,
    baselineDirtyWarning: dirty,
    warning: dirty ? '基准批次受测工作区含未提交改动，基线无法完整还原' : '',
    sourceDiffAvailable: false,
    chains: batch?.report.chains.map(({ key, steps }) => ({ key, steps: steps.map(({ key, status }) => ({ key, status })) })) ?? [],
  }
  if (!local) return { ...summary, message: '当前入口仅可查阅批次摘要，本机独立控制台可核对源码' }
  const before = await identity(root).catch(() => null)
  if (!before) return { ...summary, message: '无法核对当前工作区身份' }
  const changed = commit ? await compare(root, commit, before.commit).catch(() => null) : null
  const resolve = goDeclarations(root)
  const pageSource = desktopSources(root)
  const customer = customerProjection(customerKey || DEFAULT_DEV_CUSTOMER_SCOPE_KEY)
  const symbols = index && verifyBusinessTests(index, undefined, root).verified
  const observed = batch && chainAuditStepKeysWithEvidence(batch.report, batch.files)
  const nodes = []
  for (const entry of composition.values()) {
    const { node } = entry
    const binding = resolveNodeErpBinding(entry, catalog, modelLibrary)
    const go = binding.goTarget.map((target) => resolve(target))
    const tests = new Map(binding.verification.ruleIds.flatMap((id) =>
      (rules.get(id)?.tests || []).map((test) => [businessTestKey(test), test])))
    const pages = binding.erpEntry.map((page) => pageSource(page.path)).filter(Boolean)
    const refs = classifyReferences([...binding.sourceRefs, ...go, ...pages.map((page) => page.file),
      ...Array.from(tests.values(), (test) => test.file)], new Set(pages.filter((page) => page.shared).map((page) => page.file)))
    const changes = refs.directImplementationRefs.filter((file) => changed?.has(file)).map((file) => ({ file, commit: changed.get(file) }))
    const step = modelLibrary.chainDefinitions.get(node.chainKey)?.steps.find((item) => node.id === businessChainActionId(item.key))
    const result = batch?.report.chains.find((row) => row.key === node.chainKey)?.steps.find((row) => row.key === step?.key)
    const topology = batch?.comparison.chains.find((row) => row.key === node.chainKey)
    const definition = !step || !topology || topology.status === 'unverified' ? 'unverified'
      : topology.stepChanges.find((row) => row.key === step.key)?.status ?? 'unchanged'
    const verified = observed?.[node.chainKey]?.includes(step?.key) && batch.execution.outcome === 'passed'
    const sameSource = Boolean(changed && !dirty && batch?.source?.dirty === false && before && !before.dirty &&
      before.commit === commit && before.fingerprint === batch.source.fingerprint)
    const freshness = nodeFreshness({
      status: result?.status,
      batch,
      direct: Boolean(step),
      verified,
      changed: changes.length > 0,
      definition,
      sameSource: sameSource && topology?.status === 'unchanged',
      mapped: refs.directImplementationRefs.length > 0,
    })
    const config = customer(node)
    const verifiedCount = [...tests.keys()].filter((key) => symbols?.has(key)).length
    const { contract } = entry.actionSource || entry
    nodes.push({
      id: node.id,
      chainKey: node.chainKey,
      ...refs,
      changes,
      config,
      definition,
      chainDefinition: topology?.status,
      nodeFreshness: freshness,
      stepKey: step?.key,
      executionStatus: result?.status,
      relatedSteps: unique([...node.steps.map((item) => item.edgeKey), node.connectionStep?.edgeKey]),
      levels: {
        L1: !binding.action ? 'unmapped' : binding.complete && go.every(Boolean) && binding.rbac.every((p) => p.verified) ? 'passed' : 'missing',
        L2: !tests.size ? 'unmapped' : !symbols ? 'unverified' : verifiedCount === tests.size ? 'passed' : 'missing',
        L3: !contract.fiveTuple ? 'unmapped' : config.status === 'unmapped' ? 'unmapped' : 'passed',
        L4: freshness,
      },
      testCount: tests.size,
      verifiedCount,
    })
  }
  if (!repositoryIdentitiesEqual(before, await identity(root).catch(() => null))) {
    return { ...summary, message: '读取期间工作区已变化，请重新核对' }
  }
  return {
    ...summary,
    nodes,
    customerKey: customerKey || DEFAULT_DEV_CUSTOMER_SCOPE_KEY,
    sourceDiffAvailable: Boolean(changed),
    head: before?.commit,
    message: !batch ? '未读取批次' : !changed ? '提交差异无法核验' : ''
  }
}
