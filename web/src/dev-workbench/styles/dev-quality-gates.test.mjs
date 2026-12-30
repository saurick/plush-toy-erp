import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(
  new URL('./dev-quality-gates.css', import.meta.url),
  'utf8'
)
const styleIndex = readFileSync(new URL('./index.css', import.meta.url), 'utf8')

test('quality gates styles: stay page-scoped and imported after shared navigation', () => {
  assert.match(styleIndex, /@import '.\/dev-quality-gates\.css';/u)
  assert.doesNotMatch(css, /\.erp-dev-quality-tabs/u)
  assert.doesNotMatch(css, /^\.erp-dev-task-nav\s*\{/mu)
})

test('quality gates styles: keep compact tabs and table-local overflow', () => {
  for (const file of ['DevCiNavigation', 'DevEvidenceNavigation', 'quality-gates/QualityGateRulesView']) {
    const source = readFileSync(new URL(`../components/${file}.jsx`, import.meta.url), 'utf8')
    const tabs = source.match(/<DevTaskNav\b[^>]*>/gu)
    assert.ok(tabs?.length && tabs.every((tab) => /\bboxed\b/u.test(tab)), file)
  }
  assert.match(
    css,
    /\.erp-dev-quality-governance-view \.ant-table-wrapper[\s\S]*?overflow-x:\s*auto/u
  )
})

test('quality gates styles: reduced motion and long-content recovery remain explicit', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/u)
  assert.match(css, /overflow-wrap:\s*anywhere/u)
  assert.match(css, /max-width:\s*100%/u)
})

test('quality gates styles: environment readiness stays page-owned and compact', () => {
  assert.match(css, /\.erp-dev-quality-summary__environment/u)
  assert.match(
    css,
    /\.erp-dev-quality-summary__environment[\s\S]*?border-top:/u
  )
  assert.doesNotMatch(css, /^\.ant-alert\s*\{/mu)
})

test('diagnostics reserve the first screen for current evidence', () => {
  assert.doesNotMatch(css, /erp-dev-quality-server-evidence|erp-dev-diagnosis-map/u)
  const run = readFileSync(new URL('../components/quality-gates/QualityGateRunView.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(run, /<details|<summary|showPlan/u)
  assert.match(run, /<section className="erp-dev-quality-history"[\s\S]*?<WorkbenchRecordList/u)
})

test('quality gates styles: identity and content surfaces use the shared workbench combination', () => {
  const shared = readFileSync(new URL('./dev-workbench-pattern.css', import.meta.url), 'utf8')
  const context = readFileSync(new URL('../components/quality-gates/QualityGateContextStrip.jsx', import.meta.url), 'utf8')
  assert.match(context, /<WorkbenchFacts/u)
  assert.match(context, /<WorkbenchSection/u)
  assert.match(shared, /\.erp-workbench-facts:where\(:not\(\[data-layout='rows'\]\)\)\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/u)
  assert.doesNotMatch(css, /\.erp-dev-quality-context dl\s*\{/u)
})

test('quality gates styles: use project theme tokens instead of missing Ant CSS variables', () => {
  assert.doesNotMatch(css, /--ant-color-/u)
  for (const token of [
    '--erp-surface-bg',
    '--erp-surface-bg-soft',
    '--erp-border',
    '--erp-text-muted',
    '--erp-primary',
  ]) {
    assert.match(css, new RegExp(token, 'u'))
  }
})

test('quality gates styles: execution table keeps state semantics', () => {
  const flow = readFileSync(new URL('../components/quality-gates/QualityGateExecutionFlow.jsx', import.meta.url), 'utf8')
  const shared = readFileSync(new URL('../../common/components/table/table-base.css', import.meta.url), 'utf8')
  assert.match(flow, /<AppReadTable\s+className="erp-dev-quality-flow__table"/u)
  assert.match(shared, /table\[data-table-kind\]\s*\{[^}]*border-collapse:\s*separate;[^}]*border-spacing:\s*0;/u)
  assert.doesNotMatch(css, /border-(?:collapse|spacing)\s*:/u)
  assert.match(flow, /data-status=\{displayStatus\}/u)
  assert.match(flow, /aria-current=\{displayStatus === 'running' \? 'step' : undefined\}/u)
  assert.match(css, /\.erp-dev-quality-flow__step\[data-status='failed'\]/u)
  assert.match(css, /\.erp-dev-quality-flow__step\[data-emphasis='current'\]/u)
  assert.doesNotMatch(css, /\.erp-dev-quality-flow__track\s*\{/u)
})

test('quality gates styles: visual evidence stays semantic and scoped', () => {
  for (const selector of [
    '.erp-dev-quality-coverage__table-wrap',
    '.erp-dev-quality-managed-database__body',
  ]) {
    assert.match(css, new RegExp(selector.replaceAll('.', '\\.'), 'u'))
  }
  assert.match(
    css,
    /\.erp-dev-quality-coverage__table-wrap[\s\S]*?overflow-x:\s*auto/u
  )
  assert.doesNotMatch(css, /^\.erp-markdown-mermaid\s*\{/mu)
})
