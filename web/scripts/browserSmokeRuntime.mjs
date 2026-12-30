import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function probeBrowserSmokeURL(url, { timeoutMs = 3000 } = {}) {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
    })
    return {
      ok: response.ok || response.status === 302 || response.status === 304,
      status: response.status,
      elapsedMs: Date.now() - startedAt,
      error: '',
    }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      elapsedMs: Date.now() - startedAt,
      error:
        error?.name === 'AbortError'
          ? 'timeout'
          : String(error?.message || error),
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function writeBrowserSmokeJsonReport(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(`${filePath}.tmp`, `${JSON.stringify(payload, null, 2)}\n`)
  await fs.rename(`${filePath}.tmp`, filePath)
}

export function startBrowserSmokeDevServer({ webDir, port, backendURL, onLog }) {
  const child = spawn(
    'pnpm',
    [
      'exec',
      'vite',
      '--config',
      'vite.config.mjs',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: webDir,
      env: {
        ...process.env,
        BROWSER: 'none',
        ...(backendURL === undefined ? {} : { API_ORIGIN: backendURL }),
        ERP_VITE_PORT: String(port),
        ERP_VITE_HMR_CLIENT_PORT: String(port),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  )
  child.stdout.on('data', (chunk) => {
    onLog(chunk.toString())
  })
  child.stderr.on('data', (chunk) => {
    onLog(chunk.toString())
  })
  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      onLog(`\n[vite exited with code ${code}]`)
    }
  })
  return child
}

export async function stopBrowserSmokeDevServer(child) {
  if (!child) return
  if (child.exitCode === null) {
    child.kill('SIGTERM')
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      delay(3000),
    ])
  }
  if (child.exitCode === null) {
    child.kill('SIGKILL')
  }
}

export function entryAuditSummary(report, scope, externalBaseURL, provided) {
  const externalPort = provided ? getPortFromURL(externalBaseURL) : ''
  const externalPortReport = externalPort
    ? report.ports.find((item) => item.port === externalPort) || null
    : null
  const auditedYoyoosunURLs = report.ports
    .filter((item) => report.summary.yoyoosunPorts.includes(item.port))
    .map((item) => item.url)

  return {
    scope,
    readOnly: true,
    callsJSONRPC: false,
    writesDatabase: false,
    startsBrowser: false,
    startsDevServer: false,
    readsSecrets: false,
    externalBaseURL: externalBaseURL || '',
    externalPort,
    checkedPorts: report.summary.checkedPorts,
    yoyoosunPorts: report.summary.yoyoosunPorts,
    auditedYoyoosunURLs,
    suggestedExternalBaseURL: provided ? externalBaseURL : auditedYoyoosunURLs[0] || '',
    productCorePlaceholderPorts: report.summary.productCorePlaceholderPorts,
    htmlFallbackPorts: report.summary.htmlFallbackPorts,
    readyForStaticYoyoosunPreview: report.summary.readyForStaticYoyoosunPreview,
    externalBaseURLMatchesYoyoosun:
      !provided ||
      Boolean(
        externalPortReport?.customerConfig?.matchedCustomer &&
        externalPortReport?.customerAsset?.matchedCustomerAsset
      ),
    externalPortStatus: externalPortReport
      ? {
          config: externalPortReport.customerConfig.status,
          asset: externalPortReport.customerAsset.status,
          cwd: externalPortReport.process.cwd || '',
          command: externalPortReport.process.command || '',
        }
      : null,
    notProvenByThisAudit: report.notProvenByThisAudit,
  }
}

export async function inspectCustomerConfig(repoRoot, trialCustomerConfigScriptPath) {
  return fs
    .stat(trialCustomerConfigScriptPath)
    .then((stat) => ({
      path: path.relative(repoRoot, trialCustomerConfigScriptPath),
      exists: stat.isFile(),
      size: stat.size,
    }))
    .catch((error) => ({
      path: path.relative(repoRoot, trialCustomerConfigScriptPath),
      exists: false,
      size: 0,
      error: String(error?.message || error),
    }))
}

export function getPortFromURL(rawURL) {
  const url = new URL(rawURL)
  if (url.port) return url.port
  return url.protocol === 'https:' ? '443' : '80'
}

export async function screenshotOnFailure(page, outputDir, fileName) {
  try {
    await page.screenshot({
      path: path.resolve(outputDir, fileName),
      fullPage: true,
    })
  } catch {
    // 截图失败不覆盖主错误。
  }
}

export async function waitForBrowserSmokeServer(url, timeoutError) {
  const deadline = Date.now() + 30_000
  let lastError = 'server did not become ready'
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: 'manual' })
      if (response.ok || response.status === 302 || response.status === 304) {
        return
      }
      lastError = `unexpected status ${response.status}`
    } catch (error) {
      lastError = error.message
    }
    await delay(300)
  }
  throw timeoutError(lastError)
}
