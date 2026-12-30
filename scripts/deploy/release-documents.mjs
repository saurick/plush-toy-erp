import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { isMainModule } from '../lib/cli.mjs'

const run = promisify(execFile)

// 只返回汇总。文件路径、来源指纹及检查器诊断留在本机。
export function releaseDocumentSummary(report, { verify = false, exitCode = 0 } = {}) {
  if (report?.format !== 'plush.document-check.v1' || !Array.isArray(report.entries) ||
      !report.entries.length || !Array.isArray(report.broken)) return null
  const { entries, broken, generators } = report
  const count = (state) => entries.filter((entry) => entry?.state === state).length
  const review = count('review')
  const blocked = count('blocked')
  const unverified = entries.length - review - blocked - count('verified') - count('unchanged') - count('unbound')
  const generated = (!verify && generators == null) || (generators?.api === 'passed' && generators?.dictionary === 'passed')
  return {
    total: entries.length, blocked, review, broken: broken.length, unverified,
    ready: exitCode === 0 && generated && !blocked && !review && !broken.length && !unverified,
  }
}

// 每次用独立进程读取当前基准、帮助模块和回执，避免开发服务长期缓存旧模块。
// 正式构建使用同一检出的生成器，不把本机回执带到 Runner。
export async function readReleaseDocuments(root, { verify = false } = {}) {
  const script = path.join(root, 'scripts/docs/check-document-sync.mjs')
  if (!existsSync(script)) return null
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  // 文档检查和本地 Go 生成器不使用发布、镜像仓库或目标访问凭据。
  for (const key of Object.keys(env)) {
    if (/TOKEN|PASSWORD|PASSWD|SECRET|PRIVATE_KEY|ACCESS_KEY|DATABASE_URL|POSTGRES_DSN|DOCKER_AUTH_CONFIG/iu.test(key)) delete env[key]
  }
  try {
    const result = await run(process.execPath, [script, '--json', ...(verify ? ['--check'] : [])], {
      cwd: root, encoding: 'utf8', timeout: verify ? 300000 : 15000, maxBuffer: 8 * 1024 * 1024,
      env,
    }).catch((error) => {
      // 断链及生成失败会返回 1，仍可使用结构化结果解释阻断。
      if (error.code === 1 && !error.killed) return error
      throw error
    })
    return releaseDocumentSummary(JSON.parse(result.stdout), { verify, exitCode: result.code ?? 0 })
  } catch {
    return null
  }
}

export function requireReleaseDocuments(summary) {
  if (summary?.ready === true && Number.isSafeInteger(summary.total) && summary.total > 0 &&
      [summary.review, summary.blocked, summary.broken, summary.unverified].every((n) => n === 0)) return
  const reason = summary
    ? `文档待复核 ${summary.review} 篇，需修正 ${summary.blocked} 篇，失效引用 ${summary.broken} 处，未核验 ${summary.unverified} 篇`
    : '未能读取文档核对结果'
  throw Object.assign(new Error(`${reason}。正式发版前请先核对清零，运行 node scripts/docs/check-document-sync.mjs --verify`),
    { code: 'release_documents_not_ready' })
}

if (isMainModule(import.meta.url)) {
  try {
    requireReleaseDocuments(await readReleaseDocuments(process.cwd(), { verify: true }))
    console.log('正式发版文档核对通过')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
