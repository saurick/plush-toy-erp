import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileStamp, readThroughCache } from './devReadCache.mjs'
import { isLocalWorkbenchRequest, isSameOriginRequest, readJsonBody } from './devServerSecurity.mjs'
import { GEMINI_DELEGATION_API, validDelegation, SUBAGENT_POLICY_API, isSubagentMode, isPolicyRevision, validPolicyPair } from '../src/dev-workbench/config/devSubagentPolicy.mjs'

function validIntent(value) {
  if (!isPolicyRevision(value?.local) || !(value.remote === null || isPolicyRevision(value.remote))) return false
  if (value.action === 'retry') return Object.keys(value).length === 3
  return value.action === 'set' && isSubagentMode(value.mode) && Object.keys(value).length === 4
}

const statusCache = new Map()

// The browser has no access to the filesystem, SSH destination, or command line.
async function runInstalledPolicy(script, sourceName, intent) {
  const [installed, source] = await Promise.all([
    readFile(script), readFile(new URL(sourceName, import.meta.url)),
  ])
  if (!installed.equals(source)) throw new Error('subagent policy installation mismatch')
  const invoke = async () => {
    const output = await new Promise((resolve, reject) => {
      const child = execFile('python3', ['-I', script, intent ? 'apply' : 'status'], {
        timeout: 16000, maxBuffer: 4096,
      }, (error, stdout) => error ? reject(error) : resolve(stdout))
      child.stdin.on('error', reject)
      child.stdin.end(intent ? JSON.stringify(intent) : '')
    })
    return JSON.parse(output)
  }
  if (intent) {
    statusCache.delete(script)
    try {
      return await invoke()
    } finally {
      statusCache.delete(script)
    }
  }
  const journal = script.replace(/\.py$/u, '.jsonl')
  const stamps = await Promise.all([script, new URL(sourceName, import.meta.url), journal].map(fileStamp))
  const day = Math.floor((Date.now() + 8 * 3600000) / 86400000)
  return readThroughCache(statusCache, script, 5000, invoke, {
    version: [day, ...stamps].join(':'),
    cacheable: (value) => !value?.conflict && (sourceName === './codex-subagents.py' ? validPolicyPair(value) : validDelegation(value)),
  })
}

export function runSubagentPolicy(intent, home = homedir()) {
  return runInstalledPolicy(join(home, '.codex', 'subagents.py'), './codex-subagents.py', intent)
}

export function runGeminiDelegation(intent, home = homedir()) {
  return runInstalledPolicy(join(home, '.codex', 'gemini-delegation.py'), './gemini-delegation.py', intent)
}

export function createDevSubagentPolicyPlugin({ localWorkbench, run = runSubagentPolicy, delegate = runGeminiDelegation }) {
  // The two switches must not share revisions, CSRF tokens or an SSH wait.
  const policies = new Map([
    [SUBAGENT_POLICY_API, { run, validIntent, valid: validPolicyPair, result: ({ local, remote }) => ({ local, remote }) }],
    [GEMINI_DELEGATION_API, {
      run: delegate,
      validIntent: (value) => validDelegation(value) && Object.keys(value).length === 2,
      valid: validDelegation,
      result: ({ enabled, revision }) => ({ enabled, revision }),
    }],
  ])
  for (const policy of policies.values()) policy.csrfToken = randomBytes(32).toString('base64url')
  return {
    name: 'plush-dev-codex-subagents',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0]
        const policy = policies.get(path)
        if (!policy) return next()
        const { csrfToken } = policy
        const send = (status, body = {}) => {
          res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end(JSON.stringify(body))
        }
        const write = req.method === 'POST'
        if (!isLocalWorkbenchRequest(req, localWorkbench) ||
          Object.keys(req.headers).some((key) => key === 'forwarded' || key.startsWith('x-forwarded-')) ||
          (write && (!isSameOriginRequest(req) || req.headers['x-csrf-token'] !== csrfToken))) return send(403)
        if (!write && req.method !== 'GET') {
          res.setHeader('allow', 'GET, POST')
          return send(405)
        }
        if (req.url !== path) return send(400)
        if (policy.writing) return send(409)
        let intent
        if (write) {
          if (req.headers['content-type'] !== 'application/json') return send(415)
          intent = await readJsonBody(req, { maxBytes: 512 }).catch(() => null)
          if (!policy.validIntent(intent)) return send(400)
          if (policy.writing) return send(409)
          policy.writing = true
        }
        try {
          const result = await policy.run(intent)
          if (result.conflict) return send(409)
          if (!policy.valid(result)) return send(503)
          return send(200, { ...policy.result(result), csrfToken })
        } catch {
          return send(503)
        } finally {
          if (write) policy.writing = false
        }
      })
    },
  }
}
