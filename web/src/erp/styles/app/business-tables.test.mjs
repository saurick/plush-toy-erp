import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const stylesheet = readFileSync(
  new URL('./business-tables.css', import.meta.url),
  'utf8'
)
const copyStyles = readFileSync(
  new URL('../../components/business-list/businessCopy.css', import.meta.url),
  'utf8'
)

test('business page headers share compact layout without decorative count tiles', () => {
  assert.doesNotMatch(stylesheet, /erp-business-page-header-card__stat/u)
  const rule = stylesheet.match(/\.erp-business-page-header-card__grid\s*\{([^}]*)\}/u)
  assert.ok(rule)
  assert.match(rule[1], /display:\s*flex/u)
  assert.match(rule[1], /flex-wrap:\s*wrap/u)
})

test('可复制字段直接提供可操作的入口，触屏继续扩大点按区域', () => {
  assert.doesNotMatch(copyStyles, /data-copy-reveal|opacity:\s*0\s*;|pointer-events:\s*none|visibility:\s*hidden/u)
  assert.match(copyStyles, /@media \(pointer: coarse\)[^}]*--erp-copy-target:\s*44px/u)
})

test('copyable table content keeps the project full-text wrapping contract', () => {
  const rule = stylesheet.match(
    /\.erp-business-table-copyable-cell__content\s*\{([^}]*)\}/u
  )
  assert.ok(rule, 'expected copyable table cell content rule')
  assert.match(rule[1], /white-space:\s*normal\s*;/u)
  assert.match(rule[1], /overflow-wrap:\s*anywhere\s*;/u)
  assert.doesNotMatch(rule[1], /text-overflow:\s*ellipsis\s*;/u)
})
