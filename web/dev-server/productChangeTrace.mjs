import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stableSha256 } from '../../scripts/lib/stable-json.mjs'
import { createGitlabDeliveryProvider } from '../../scripts/deploy/gitlab-delivery-provider.mjs'
import {
  readAllDeliveryOperations,
  readDeliveryOperationReceipt,
  resolveDeliveryOperationStore,
} from '../../scripts/deploy/delivery-operation-store.mjs'
import { projectGitlabCiEvidence } from '../../scripts/deploy/gitlab-ci-evidence.mjs'
import { ProductChangeError, productChangeHistory } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

const run = promisify(execFile)
const shaPattern = /^[a-f0-9]{40}$/u
const trailer = 'Requirement-Decision'

export function decisionIdentity(record, version, current = false) {
  const decisions = record && productChangeHistory(record).filter((event) => event.type === 'decided')
  const event = decisions?.find((item) => item.decisionVersion === version)
  if (!event || (current && (record.status !== 'confirmed' || decisions[0] !== event))) {
    throw new ProductChangeError('conflict')
  }
  // 独立控制台可能有相同的自增 ID。固定决定和确认时间，不把后续编辑、验收或正文写入 Git。
  return stableSha256({ id: record.id, version, at: event.at, decision: event.decision })
}

export function decisionTrailer(record, version) {
  return `${trailer}: ${decisionIdentity(record, version, true)}`
}

async function git(root, args) {
  const { stdout } = await run('git', ['--no-optional-locks', '--no-replace-objects', ...args], {
    cwd: root,
    timeout: 5000,
    maxBuffer: 256 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  })
  return stdout.trim()
}

export async function linkedCommits(root, identity) {
  if (!/^[a-f0-9]{64}$/u.test(identity)) throw new ProductChangeError('invalid')
  const lines = await git(root, [
    'log',
    '--topo-order',
    '--no-show-signature',
    '--fixed-strings',
    `--grep=${trailer}: ${identity}`,
    `--format=%H%x09%cI%x09%(trailers:key=${trailer},valueonly,separator=%x2C)`,
    'HEAD',
    '--',
  ])
  return lines.split('\n').flatMap((line) => {
    const [sha, at, keys] = line.split('\t')
    return shaPattern.test(sha) && keys?.split(',').includes(identity) ? [{ sha, at }] : []
  })
}

async function containsCommit(root, sha, candidate) {
  if (!shaPattern.test(candidate)) throw new ProductChangeError('invalid')
  if (sha === candidate) return true
  try {
    await git(root, ['merge-base', '--is-ancestor', sha, candidate])
    return true
  } catch (error) {
    if (error.code === 1) return false
    throw error
  }
}

function deliveryReceipts(root) {
  const store = resolveDeliveryOperationStore(root)
  return readAllDeliveryOperations(store).flatMap((op) => {
    if (!['promote', 'rollback'].includes(op.action) || op.status !== 'passed') return []
    const evidence = readDeliveryOperationReceipt(store, op)
    if (evidence?.receipt.status !== 'passed') return []
    return [{ id: op.id, sha: op.gitSha, version: op.version, target: op.target, action: op.action, at: op.updatedAt }]
  })
}

async function linkedVersions(items, contains, sha) {
  const matches = []
  let incomplete = false
  const seen = new Map()
  for (const item of items) {
    try {
      if (!seen.has(item.sha)) seen.set(item.sha, await contains(sha, item.sha))
      if (seen.get(item.sha)) matches.push({ ...item, exact: sha === item.sha })
    } catch {
      incomplete = true
    }
  }
  return { status: incomplete ? 'partial' : 'read', items: matches }
}

export function createChangeTraceReader({
  projectRoot,
  env = process.env,
  provider,
  localOnly = false,
  commits = linkedCommits,
  receipts = deliveryReceipts,
  contains = (sha, candidate) => containsCommit(projectRoot, sha, candidate),
}) {
  // 浏览器只核对本地提交与部署记录。显式 CLI 追踪才核对远端。
  function source() {
    if (provider) return provider
    const credentials = { PLUSH_GITLAB_TOKEN: env.PLUSH_GITLAB_READ_TOKEN || env.PLUSH_GITLAB_TOKEN }
    if (!credentials.PLUSH_GITLAB_TOKEN) throw new Error('unavailable')
    const signal = AbortSignal.timeout(16000)
    return createGitlabDeliveryProvider({
      projectRoot,
      env: credentials,
      request: (url, options) => fetch(url, { ...options, signal }),
    })
  }
  return async (record, version, selected = '') => {
    const identity = decisionIdentity(record, version)
    const result = { id: record.id, version, commits: [], git: 'read' }
    try {
      result.commits = await commits(projectRoot, identity)
    } catch {
      return { ...result, git: 'unavailable' }
    }
    const sha = selected || result.commits[0]?.sha
    if (!sha) return result
    if (!result.commits.some((item) => item.sha === sha)) throw new ProductChangeError('invalid')
    async function ci() {
      const timings = await source().listPipelineTimings({ sha, limit: 10 })
      const { status, pipeline } = projectGitlabCiEvidence(timings, { commit: sha, dirty: true })
      return { status, pipeline: pipeline?.id || null, at: pipeline?.finishedAt || null }
    }
    async function releases() {
      const versions = await source().listVersions({ limit: 10 })
      return linkedVersions(
        versions
          .filter((v) => v.status === 'published' && v.completeAssets === true)
          .map((v) => ({ sha: v.gitSha, version: v.version, at: v.publishedAt })),
        contains,
        sha
      )
    }
    const unavailable = () => ({ status: 'unavailable', items: [] })
    const local = Promise.resolve()
      .then(() => linkedVersions(receipts(projectRoot).slice(0, 50), contains, sha))
      .catch(unavailable)
    if (localOnly) return { ...result, sha, deployments: await local }
    const [gate, published, deployments] = await Promise.all([
      ci().catch(() => ({ status: 'unavailable' })),
      releases().catch(unavailable),
      local,
    ])
    return { ...result, sha, ci: gate, releases: published, deployments }
  }
}
