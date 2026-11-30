import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeDurableJson } from './lib/durable-json.mjs'
import { readNamedNodeTest } from './lib/node-named-test-evidence.mjs'
import { namedWebRuleReportPath, requireNamedWebRule } from './lib/named-web-rule-contract.mjs'
import { readRepositoryIdentity, repositoryIdentitiesEqual } from './lib/repository-identity.mjs'

export async function executeNamedWebRule(root, testId, operationId) {
  const test = requireNamedWebRule(testId)
  const file = path.join(root, namedWebRuleReportPath(operationId))
  const repositoryBefore = await readRepositoryIdentity(root)
  const pattern = `^${test.name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`
  const child = spawnSync(
    process.execPath,
    [
      'scripts/qa/run-test-gate.mjs',
      '--kind',
      'node',
      '--label',
      'named-web-rule',
      '--timeout-ms',
      '180000',
      '--',
      process.execPath,
      '--test',
      '--test-reporter=tap',
      `--test-name-pattern=${pattern}`,
      test.file,
    ],
    {
      cwd: root,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    }
  )
  const repositoryAfter = await readRepositoryIdentity(root)
  const result = readNamedNodeTest(child.stdout, test)
  if (
    !repositoryIdentitiesEqual(repositoryBefore, repositoryAfter) ||
    (result.status === 'passed' && child.status !== 0)
  )
    result.status = 'not_proven'
  writeDurableJson(file, {
    kind: 'plush.named-web-rule-receipt/v1',
    operationId,
    repositoryBefore,
    repositoryAfter,
    finishedAt: new Date().toISOString(),
    result,
  })
  return result.status === 'passed'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [testId, operationId, ...extra] = process.argv.slice(2)
  try {
    if (extra.length) throw new Error('固定 Web 验证参数无效')
    const passed = await executeNamedWebRule(process.cwd(), testId, operationId)
    process.exitCode = passed ? 0 : 1
  } catch {
    process.stderr.write('Web 具名检查未生成有效回执。\n')
    process.exitCode = 1
  }
}
