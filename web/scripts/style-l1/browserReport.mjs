import path from 'node:path'

export function defaultStyleL1Directory(webDir, browser) {
  const folder = { chromium: 'style-l1', chrome: 'style-l1-chrome', webkit: 'style-l1-webkit' }[browser]
  return path.resolve(webDir, 'output', 'playwright', folder)
}

export const STYLE_L1_RESULTS_FILE = 'scenario-results.json'
