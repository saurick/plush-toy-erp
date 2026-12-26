import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isLocalWorkbenchRequest, isSameOriginRequest, readJsonBody } from './devServerSecurity.mjs'
import { SUBAGENT_POLICY_API, isPolicyRevision, validPolicyPair } from '../src/dev-workbench/config/devSubagentPolicy.mjs'

function validIntent(value) {
  if (!isPolicyRevision(value?.local) || !(value.remote === null || isPolicyRevision(value.remote))) return false
  if (value.action === 'retry') return Object.keys(value).length === 3
  return value.action === 'set' && typeof value.enabled === 'boolean' && Object.keys(value).length === 4
}

// The browser has no access to the filesystem, SSH destination, or command line.
export async function runSubagentPolicy(intent, home = homedir()) {
  const script = join(home, '.codex', 'subagents.py')
  const [installed, source] = await Promise.all([
    readFile(script), readFile(new URL('./codex-subagents.py', import.meta.url)),
  ])
  if (!installed.equals(source)) throw new Error('subagent policy installation mismatch')
  const output = await new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', script, intent ? 'apply' : 'status'], {
      timeout: 16000, maxBuffer: 4096,
    }, (error, stdout) => error ? reject(error) : resolve(stdout))
    child.stdin.on('error', reject)
    child.stdin.end(intent ? JSON.stringify(intent) : '')
  })
  return JSON.parse(output)
}

export function createDevSubagentPolicyPlugin({ localWorkbench, run = runSubagentPolicy }) {
  const csrfToken = randomBytes(32).toString('base64url')
  let writing = false
  return {
    name: 'plush-dev-codex-subagents',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== SUBAGENT_POLICY_API) return next()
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
        if (req.url !== SUBAGENT_POLICY_API) return send(400)
        if (writing) return send(409)
        let intent
        if (write) {
          if (req.headers['content-type'] !== 'application/json') return send(415)
          intent = await readJsonBody(req, { maxBytes: 512 }).catch(() => null)
          if (!validIntent(intent)) return send(400)
          if (writing) return send(409)
          writing = true
        }
        try {
          const result = await run(intent)
          if (result.conflict) return send(409)
          if (!validPolicyPair(result)) return send(503)
          return send(200, { local: result.local, remote: result.remote, csrfToken })
        } catch {
          return send(503)
        } finally {
          if (write) writing = false
        }
      })
    },
  }
}
