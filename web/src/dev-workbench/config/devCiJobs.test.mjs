import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import stylelint from 'stylelint'
import { styleExamples, viewportExample } from './devCiStyleExamples.mjs'

test('illustrated thresholds match the project Stylelint rules and viewport assertion', async () => {
  const path = (relative) => fileURLToPath(new URL(`../../../${relative}`, import.meta.url))
  for (const [i, rule] of styleExamples.entries()) {
    for (const item of rule.samples) {
      const { results } = await stylelint.lint({
        code: `${rule.selector} { ${item.declaration} }`,
        codeFilename: path(i ? 'src/erp/styles/app/example.css' : 'src/dev-workbench/example.css'),
        configFile: path('.stylelintrc'),
        maxWarnings: 0,
      })
      const warnings = results[0].warnings.map(({ rule }) => rule)
      assert.deepEqual(warnings, item.accepted ? [] : [rule.rule || 'erp/style-boundaries'], item.label)
    }
  }
  assert.deepEqual(viewportExample.samples.map((item) => item.accepted), [true, true, false])
})
