#!/usr/bin/env node
import { inspectSourceProbes } from './lib/source-probes.mjs'

const args = process.argv.slice(2)
let report
try {
  if (args.length && (args.length !== 1 || args[0] !== '--json')) throw new Error('仅支持 --json')
  report = inspectSourceProbes()
} catch (error) {
  report = { status: 'error', issues: [error.message] }
}
if (args.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  if (report.documents) console.log('文档 %d 篇，绑定 %d 篇，探针 %d 项，业务补充 %d 篇', report.documents, report.bound, report.probes, report.supplements)
  for (const issue of report.issues) console.error(issue)
  console.log('源码与宿主核对', report.status)
}
if (report.status !== 'passed') process.exitCode = 1
