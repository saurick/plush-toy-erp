import { businessTestKey } from './business-rule-catalog.mjs'

export function readNamedNodeTest(text, entry) {
  const lines = String(text).split('\n')
  const matches = lines.flatMap((line, index) =>
    /^(?:not ok|ok) \d+ - /u.test(line) &&
    line.replace(/^(?:not ok|ok) \d+ - /u, '').replace(/ #\s+(?:SKIP|TODO)\b.*$/iu, '') ===
      entry.name
      ? [index]
      : []
  )
  const counts = { executed: 0, passed: 0, failed: 0, skipped: 0 }
  let status = 'missing'
  if (matches.length === 1) {
    const end = matches[0]
    const start = lines.lastIndexOf(`# Subtest: ${entry.name}`, end)
    const children =
      start < 0
        ? []
        : lines.slice(start + 1, end).filter((line) => /^\s+(?:not ok|ok) \d+ - /u.test(line))
    for (const line of [...children, lines[end]]) {
      counts.executed += 1
      if (/#\s+(?:SKIP|TODO)\b/iu.test(line)) counts.skipped += 1
      else if (line.trimStart().startsWith('not ok')) counts.failed += 1
      else counts.passed += 1
    }
    status = counts.failed ? 'failed' : counts.skipped ? 'skipped' : 'passed'
  }
  return { id: businessTestKey(entry), status, counts }
}
