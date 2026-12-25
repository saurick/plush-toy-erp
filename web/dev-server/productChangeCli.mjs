import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { stableSha256, stableStringify } from '../../scripts/lib/stable-json.mjs'
import { readRepositoryIdentity, repositoryIdentitiesEqual } from '../../scripts/qa/lib/repository-identity.mjs'
import { verifyNodeTestSummary } from '../../scripts/qa/verify-node-test-summary.mjs'
import { readChangeFiles } from './productChangeFiles.mjs'
import { createProductChangeStore } from './devProductChangeDatabase.mjs'
import { createChangeTraceReader, decisionTrailer } from './productChangeTrace.mjs'
import {
  PRODUCT_CHANGE_FIELDS,
  ProductChangeError,
  filterProductChangeRecords,
  productChangeHistory,
} from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const invalid = () => {
  throw new ProductChangeError('invalid')
}
const positive = (n) => Number.isSafeInteger(n) && n > 0

function requestId(key) {
  if (typeof key !== 'string' || !key.trim() || key.length > 160) invalid()
  const digest = stableSha256(['product-change', key])
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    digest.slice(12, 16),
    digest.slice(16, 20),
    digest.slice(20, 32),
  ].join('-')
}

function summary(record) {
  const versions = productChangeHistory(record).filter((entry) => entry.type === 'decided')
  return {
    id: record.id,
    title: record.title,
    status: record.status,
    revision: record.events.length,
    version: versions.length,
  }
}

async function verify({ suites, label, version }) {
  if (
    !Array.isArray(suites) ||
    !suites.length ||
    suites.length > 40 ||
    suites.some(
      (file) =>
        typeof file !== 'string' ||
        !/^(?:web|scripts)\/[\w./-]+\.test\.mjs$/u.test(file) ||
        path.normalize(file) !== file ||
        file.includes('/node_modules/')
    )
  ) {
    invalid()
  }
  const before = await readRepositoryIdentity(root)
  const run = spawnSync(
    process.execPath,
    [
      'scripts/qa/run-test-gate.mjs',
      '--kind',
      'node',
      '--label',
      'decision',
      '--',
      'node',
      '--test',
      '--test-reporter=tap',
      ...suites,
    ],
    { cwd: root, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
  )
  if (run.stdout) process.stderr.write(run.stdout)
  if (run.stderr) process.stderr.write(run.stderr)
  const result = verifyNodeTestSummary(run.stdout || '')
  if (run.error || !result.tests || !repositoryIdentitiesEqual(before, await readRepositoryIdentity(root))) {
    throw new ProductChangeError('conflict')
  }
  return {
    label,
    version,
    sha: before.commit,
    fingerprint: before.fingerprint,
    dirty: before.dirty,
    passed: run.status === 0 && result.ok,
    tests: result.tests,
  }
}

export async function runChangeCommand(
  input,
  { store, trace = createChangeTraceReader({ projectRoot: root }), check = verify }
) {
  const { action, id, version, revision, values, key } = input
  if ((input.files !== undefined || input.removeBasis !== undefined) && !['create', 'correct', 'decide'].includes(action)) invalid()
  if (action === 'find') {
    if (typeof input.query !== 'string' || !input.query.trim()) invalid()
    return filterProductChangeRecords(await store.list(), { query: input.query }).map(summary)
  }
  if (action !== 'create' && !positive(id)) invalid()
  if (['trailer', 'trace', 'verify', 'accept'].includes(action) && !positive(version)) invalid()
  const read = async () => {
    const record = await store.get(id)
    if (!record) invalid()
    return record
  }
  if (action === 'show') return read()
  if (action === 'trailer') return decisionTrailer(await read(), version)
  if (action === 'trace') return trace(await read(), version, input.sha)
  if (action !== 'create' && !positive(revision)) invalid()
  const command = { action, id, revision, requestId: requestId(key) }
  if (action === 'verify' || action === 'accept') {
    const record = await read()
    if (record.events.length !== revision) throw new ProductChangeError('conflict')
    if (action === 'verify') {
      decisionTrailer(record, version)
      command.values = await check(input)
    } else {
      if (!/^[a-f0-9]{40}$/u.test(input.sha) || !values?.operation) invalid()
      const evidence = await trace(record, version, input.sha)
      const target = evidence.deployments?.items.find((item) => item.id === values.operation)
      if (!target || evidence.sha !== input.sha) throw new ProductChangeError('conflict')
      command.values = {
        version,
        implementation: input.sha,
        operation: target.id,
        release: target.version,
        target: target.target,
        sha: target.sha,
        result: values.result,
        role: values.role,
        reference: values.reference,
      }
    }
    const saved = await store.appendEvidence(command)
    return { ...summary(saved), evidence: command.values }
  }
  if (
    !['create', 'correct', 'decide'].includes(action) ||
    !values ||
    Array.isArray(values) ||
    typeof values !== 'object'
  ) {
    invalid()
  }
  // 修正沿用现有完整表单合同，未给出的字段保持原值。空串表示明确清空。
  // 附件修正可能改变确认状态。用原始输入计算回执，补全字段留在持锁的事务内。
  const filePatch = action === 'correct' && (input.files !== undefined || input.removeBasis !== undefined)
  const fields = action === 'correct' && !filePatch ? await read() : null
  const merged = fields
    ? { ...Object.fromEntries(Object.keys(PRODUCT_CHANGE_FIELDS).map((field) => [field, fields[field]])), ...values }
    : values
  if (input.files !== undefined) command.uploads = await readChangeFiles(input.files)
  if (input.removeBasis !== undefined) command.removeBasis = input.removeBasis
  const saved = await store.save({ ...command, values: JSON.parse(stableStringify(merged)) }, { filePatch })
  return summary(saved)
}

async function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--help') {
    console.log(
      '从标准输入读取一条 JSON 命令。支持 find、show、create、correct、decide、verify、trace、accept。详见 web/dev-server/README.md 的需求变更台账。'
    )
    return
  }
  const store = createProductChangeStore()
  try {
    if (args[0] === 'trailer' && args.length > 1) {
      const lines = []
      for (const ref of args.slice(1)) {
        if (!/^[1-9]\d*:[1-9]\d*$/u.test(ref)) invalid()
        const [id, version] = ref.split(':').map(Number)
        lines.push(await runChangeCommand({ action: 'trailer', id, version }, { store }))
      }
      console.log(lines.join('\n'))
      return
    }
    if (args.length) invalid()
    const input = JSON.parse(readFileSync(0, 'utf8'))
    const result = await runChangeCommand(input, { store })
    console.log(JSON.stringify(result))
    if (input.action === 'verify' && !result.evidence.passed) process.exitCode = 1
  } finally {
    await store.close()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      error instanceof ProductChangeError
        ? error.message
        : '需求操作未完成。请核对输入、控制台专用库和证据来源，写入结果未知时先读回。'
    )
    process.exitCode = 1
  })
}
