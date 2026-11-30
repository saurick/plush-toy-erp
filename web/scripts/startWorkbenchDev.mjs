import path from 'node:path'
import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import { normalizeAPIOrigin } from '../../scripts/local-runtime-preflight-core.mjs'
import { stopWebInstance, webInstanceSignature, WORKBENCH_VITE_CONFIG } from './devWebInstance.mjs'
import { resolveWorkbenchDevPort } from './localPort.mjs'
import { resolveDevGitlabCredential, runManagedVite } from './startWebDev.mjs'

async function main() {
  const webRoot = path.resolve(import.meta.dirname, '..')
  const projectRoot = path.dirname(webRoot)
  const ports = loadDevPorts(projectRoot)
  const port = resolveWorkbenchDevPort(ports, process.env.PORT)
  const apiOrigin = normalizeAPIOrigin(process.env.API_ORIGIN || `http://127.0.0.1:${ports.http}`)
  const gitlabCredential = await resolveDevGitlabCredential()
  const signature = webInstanceSignature({
    projectRoot, apiOrigin, frontendOnly: true, viteArgs: [WORKBENCH_VITE_CONFIG],
  })
  await stopWebInstance(port, webRoot, { workbench: true })
  process.stdout.write(`工作台 http://127.0.0.1:${port}/__dev\n`)
  process.exitCode = await runManagedVite(
    [],
    { apiOrigin, frontendOnly: true },
    gitlabCredential,
    { ...process.env, ERP_VITE_PORT: String(port), ERP_DEV_START_SIGNATURE: signature },
    { configFile: WORKBENCH_VITE_CONFIG },
  )
}

main().catch((error) => {
  process.stderr.write(`[start-workbench] ${error.message}\n`)
  process.exitCode = 1
})
