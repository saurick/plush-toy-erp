import { readFile, readdir } from 'node:fs/promises'
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { fileStamp, readThroughCache } from './devReadCache.mjs'
import {
  parseOpenAIYaml,
  parseSkillFrontmatter,
  validateSkillRoot,
} from '../../scripts/qa/skill-health.mjs'
import {
  DEV_PROJECT_SKILLS_API,
  inspectProjectSkillExecutionGuides,
} from '../src/dev-workbench/config/devProjectSkills.mjs'
import { COLLABORATION_SKILL, readAgentRoles } from '../src/dev-workbench/config/devProjectSkillsRoles.mjs'
import {
  isDevWorkbenchRequest,
  isSameOriginRequest,
} from './devServerSecurity.mjs'

const SKILLS_ROOT = '.agents/skills'

export function readProjectSkills(
  projectRoot,
  {
    inspectGuides = inspectProjectSkillExecutionGuides,
    parseAgentRoles = readAgentRoles,
    contents,
    health,
  } = {}
) {
  const root = path.resolve(projectRoot)
  const validation = health ?? validateSkillRoot(root)
  const errors = validation.errors.map((error) =>
    error.replaceAll(`${root}/`, '')
  )
  const read = contents ? (file) => contents.get(file) ?? '' : (file) =>
    fs.existsSync(path.join(root, file))
      ? fs.readFileSync(path.join(root, file), 'utf8')
      : ''
  const index = read(`${SKILLS_ROOT}/README.md`)
  const skills = validation.skills.map((name) => {
    const sourcePath = `${SKILLS_ROOT}/${name}/SKILL.md`
    const metadataPath = `${SKILLS_ROOT}/${name}/agents/openai.yaml`
    const source = read(sourcePath)
    let frontmatter = {}
    let metadata = {}
    // Invalid entries stay visible with the validator's original diagnostics.
    try {
      frontmatter = parseSkillFrontmatter(source, sourcePath)
    } catch {
      /* Reported by validator. */
    }
    try {
      metadata = parseOpenAIYaml(read(metadataPath), metadataPath)
    } catch {
      /* Reported by validator. */
    }
    const indexRow = index
      .split(/\r?\n/u)
      .find((line) => line.includes(`\`$${name}\``))
    const scope =
      indexRow?.split('|')[2]?.trim() || frontmatter.description || ''
    const execution = inspectGuides(source)
    return {
      name,
      title: (frontmatter.description || name)
        .split(/[。，；]/u)[0]
        .replace(/（plush-toy-erp）|\s*\(plush-toy-erp\)/gu, '')
        .replace(/^项目/u, ''),
      scope,
      summary: metadata.short_description || '',
      sourcePath,
      ...(name === COLLABORATION_SKILL ? { agentRoles: parseAgentRoles(source) } : {}),
      issues: errors.filter((error) =>
        error.includes(`${SKILLS_ROOT}/${name}/`)
      ),
      topics: execution.topics,
      flowIssues: execution.errors,
    }
  })
  const topics = skills.flatMap((skill) => skill.topics)
  const passingTopics = topics.filter(({ check }) => check.status === 'ok').length
  return {
    source: SKILLS_ROOT,
    checkedAt: new Date().toISOString(),
    health: { status: errors.length ? 'failed' : 'ok', errors },
    flowHealth: {
      status: passingTopics === topics.length && skills.length &&
        skills.every((skill) => skill.flowIssues.length === 0) ? 'ok' : 'failed',
      topicCount: topics.length,
      passingTopics,
    },
    skills,
  }
}

// 正式校验器会同步核验 Markdown 跨目录链接。只在缓存失效时启动一次性工作线程。
function validateOffThread(root) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./devSkillValidationWorker.mjs', import.meta.url), { workerData: root })
    let result
    worker.once('message', (value) => { result = value })
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code === 0 && result) resolve(result)
      else reject(new Error('Skill validation incomplete'))
    })
  })
}

async function skillFiles(root) {
  const entries = await readdir(path.join(root, SKILLS_ROOT), { recursive: true, withFileTypes: true })
  if (entries.some((entry) => entry.isSymbolicLink())) throw new Error('Skill source must not be a symlink')
  const files = entries.filter((entry) => entry.isDirectory() || entry.name.endsWith('.md') || entry.name === 'openai.yaml')
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name))).sort()
  const stamps = await Promise.all(files.map((file) => fileStamp(path.join(root, file))))
  return { files, version: JSON.stringify([files, stamps]) }
}

export function createDevProjectSkillsPlugin({
  projectRoot,
  readSnapshot,
} = {}) {
  return {
    name: 'plush-dev-project-skills',
    apply: 'serve',
    configureServer(server) {
      const snapshots = new Map()
      const requests = new Map()
      let parsers
      // Skill 在 Vite 根目录之外。只通知失效，正文仍经受控的快照接口读取。
      if (server.watcher) {
        const directory = path.resolve(projectRoot, SKILLS_ROOT)
        const notify = (event, file) => {
          if (!['add', 'change', 'unlink'].includes(event)) return
          if (!path.resolve(file).startsWith(directory + path.sep)) return
          requests.clear()
          snapshots.clear()
          server.ws.send({ type: 'custom', event: 'plush:project-skills-update' })
        }
        server.watcher.add(directory)
        server.watcher.on('all', notify)
        server.httpServer?.once('close', () => server.watcher.off('all', notify))
      }

      // 开发态经 Vite 模块图动态加载解析器，避免前端 HMR 后与旧 Node 缓存错位。
      const loadSnapshot = () => readThroughCache(requests, 'pending', 0, async () => {
        if (readSnapshot) return readSnapshot()
        const root = path.resolve(projectRoot)
        const [{ files, version }, skillsMod, rolesMod] = await Promise.all([
          skillFiles(root),
          server.ssrLoadModule?.('/src/dev-workbench/config/devProjectSkills.mjs'),
          server.ssrLoadModule?.('/src/dev-workbench/config/devProjectSkillsRoles.mjs'),
        ])
        const inspectGuides = skillsMod?.inspectProjectSkillExecutionGuides ?? inspectProjectSkillExecutionGuides
        const parseAgentRoles = rolesMod?.readAgentRoles ?? readAgentRoles
        if (parsers?.inspectGuides !== inspectGuides || parsers?.parseAgentRoles !== parseAgentRoles) {
          snapshots.clear()
          parsers = { inspectGuides, parseAgentRoles }
        }
        // 校验器还会核对 Skill 目录之外的引用，限制这部分结果的复用时间。
        return readThroughCache(snapshots, 'skills', 5000, async () => {
          const inputs = files.filter((file) => /\/(?:SKILL\.md|agents\/openai\.yaml)$/u.test(file) || file === `${SKILLS_ROOT}/README.md`)
          const [health, rows] = await Promise.all([
            validateOffThread(root),
            Promise.all(inputs.map(async (file) => [file, await readFile(path.join(root, file), 'utf8')])),
          ])
          if ((await skillFiles(root)).version !== version) throw new Error('Skill files changed during validation')
          return readProjectSkills(root, { inspectGuides, parseAgentRoles, health, contents: new Map(rows) })
        }, { version })
      })
      server.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url || '/', 'http://localhost')
        if (url.pathname !== DEV_PROJECT_SKILLS_API) return next()
        const reply = (status, value) => {
          response.writeHead(status, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          })
          response.end(JSON.stringify(value))
        }
        if (
          !isDevWorkbenchRequest(request) ||
          (request.headers.origin && !isSameOriginRequest(request)) ||
          (request.headers['sec-fetch-site'] &&
            !['same-origin', 'none'].includes(
              request.headers['sec-fetch-site']
            ))
        ) {
          return reply(403, {
            message: '请从受控的研发控制台入口查看项目 Skill',
          })
        }
        if (request.method !== 'GET') {
          response.setHeader('allow', 'GET')
          return reply(405, { message: '项目 Skill 仅支持读取' })
        }
        if (
          url.search ||
          request.headers['transfer-encoding'] ||
          (request.headers['content-length'] &&
            request.headers['content-length'] !== '0')
        ) {
          return reply(400, {
            message: '项目 Skill 查询不接受路径、命令或目标参数',
          })
        }
        try {
          return reply(200, await loadSnapshot())
        } catch {
          return reply(503, {
            message: '项目 Skill 暂时无法读取，请检查工作区文件后重试',
          })
        }
      })
    },
  }
}
