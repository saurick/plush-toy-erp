import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { CI_PLAYWRIGHT_RUNTIME } from '../../scripts/qa/ci-playwright-runtime.mjs'
import { defaultStyleL1Directory, STYLE_L1_RESULTS_FILE } from '../scripts/style-l1/browserReport.mjs'
import { boundedFile } from './readEvidenceFile.mjs'

const version = /^\d{1,5}(?:\.\d{1,6}){2,3}$/u

async function installedVersion(file, extract) {
  try {
    const value = extract((await boundedFile(file, 256 * 1024)).toString('utf8'))
    return typeof value === 'string' && version.test(value) ? value : null
  } catch {
    return null
  }
}

async function readRun(webDir, browser) {
  const directory = defaultStyleL1Directory(webDir, browser)
  try {
    // 仅投影固定目录的统计，隔离运行、错误原文和本机路径不进入控制台。
    if ((await realpath(directory)) !== directory) return 'invalid'
    const bytes = await boundedFile(path.join(directory, STYLE_L1_RESULTS_FILE), 4 * 1024 * 1024)
    const rows = JSON.parse(bytes.toString('utf8'))
    if (!Array.isArray(rows) || !rows.length) return 'invalid'
    const { selectedCount, browserVersion, playwrightVersion, recordedAt } = rows.at(-1)
    if (
      !Number.isSafeInteger(selectedCount) || selectedCount < rows.length ||
      typeof browserVersion !== 'string' || !version.test(browserVersion) ||
      typeof playwrightVersion !== 'string' || !version.test(playwrightVersion) ||
      typeof recordedAt !== 'string' || new Date(recordedAt).toISOString() !== recordedAt ||
      new Set(rows.map((row) => row.name)).size !== rows.length ||
      !rows.every((row) => typeof row.name === 'string' && row.name &&
        row.browser === browser && row.browserVersion === browserVersion &&
        row.playwrightVersion === playwrightVersion && row.selectedCount === selectedCount &&
        (row.status === 'passed' || row.status === 'failed'))
    ) return 'invalid'
    const failed = rows.filter((row) => row.status === 'failed').length
    return { browserVersion, playwrightVersion, recordedAt, selectedCount, passed: rows.length - failed, failed }
  } catch (error) {
    return error.code === 'ENOENT' ? null : 'invalid'
  }
}

export async function readBrowserEnvironment(root) {
  const webDir = path.join(await realpath(root), 'web')
  const [installedPlaywright, installedChrome, chromiumRun, chromeRun] = await Promise.all([
    installedVersion(path.join(webDir, 'node_modules/playwright/package.json'), (text) => JSON.parse(text).version),
    process.platform === 'darwin'
      ? installedVersion('/Applications/Google Chrome.app/Contents/Info.plist', (text) =>
          text.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([\d.]+)<\/string>/u)?.[1])
      : null,
    readRun(webDir, 'chromium'),
    readRun(webDir, 'chrome'),
  ])
  return {
    playwrightVersion: CI_PLAYWRIGHT_RUNTIME.playwrightVersion,
    chromiumVersion: CI_PLAYWRIGHT_RUNTIME.chromiumVersion,
    installedPlaywright,
    installedChrome,
    chromiumRun,
    chromeRun,
  }
}
