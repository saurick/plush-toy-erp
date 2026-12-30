import assert from 'node:assert/strict'
import test from 'node:test'
import { alignDecisionAttachments, alignDecisionLines, decisionNumberChanges } from './devProductCoreDecisionDiff.mjs'

test('keeps the surrounding lines aligned when a rule changes in the middle', () => {
  assert.deepEqual(alignDecisionLines('采购\n超过 5 万需复核\n财务入账', '采购\n超过 3 万需复核\n财务入账'), [
    { before: '采购', after: '采购', changed: false },
    { before: '超过 5 万需复核', after: '超过 3 万需复核', changed: true },
    { before: '财务入账', after: '财务入账', changed: false },
  ])
})

test('represents insertions and removals without shifting later rules', () => {
  assert.deepEqual(alignDecisionLines('开始\n保留\n旧条款\n完成', '开始\n新条款\n保留\n完成'), [
    { before: '开始', after: '开始', changed: false },
    { before: null, after: '新条款', changed: true },
    { before: '保留', after: '保留', changed: false },
    { before: '旧条款', after: null, changed: true },
    { before: '完成', after: '完成', changed: false },
  ])
})

test('preserves repeated and blank lines while tolerating different newline encodings', () => {
  assert.deepEqual(alignDecisionLines('复核\r\n\r\n复核\r\n完成', '复核\n\n复核\n新增\n完成'), [
    { before: '复核', after: '复核', changed: false },
    { before: '', after: '', changed: false },
    { before: '复核', after: '复核', changed: false },
    { before: null, after: '新增', changed: true },
    { before: '完成', after: '完成', changed: false },
  ])
  assert.deepEqual(alignDecisionLines('', '新增'), [{ before: null, after: '新增', changed: true }])
  assert.deepEqual(alignDecisionLines('移除', ''), [{ before: '移除', after: null, changed: true }])
})

test('compares known snapshot fields against an absent historical field', () => {
  assert.deepEqual(alignDecisionLines(undefined, '补齐验收条件'), [{ before: null, after: '补齐验收条件', changed: true }])
  assert.deepEqual(alignDecisionLines('补齐验收条件', undefined), [{ before: '补齐验收条件', after: null, changed: true }])
})

test('matches attachment references by their full URL regardless of order', () => {
  const flow = '/__dev/flow-explorer'
  const docs = '/__dev/docs'
  const original = 'https://example.org/old/record.pdf'
  const added = 'https://example.org/new/record.pdf'
  assert.deepEqual(alignDecisionAttachments(`${original}\n${flow}\n${docs}`, `${docs}\n${added}\n${flow}`), [
    { before: original, after: null, changed: true },
    { before: flow, after: flow, changed: false },
    { before: docs, after: docs, changed: false },
    { before: null, after: added, changed: true },
  ])
  assert.deepEqual(alignDecisionAttachments(undefined, added), [{ before: null, after: added, changed: true }])
})

test('highlights swapped or repeated amounts at the clause where they change', () => {
  const amounts = (left, right) => decisionNumberChanges(left, right).map(({ value }) => value)
  const before = '渠道 A 满 5,000 元、渠道 B 满 10,000 元'
  const after = '渠道 A 满 10,000 元、渠道 B 满 5,000 元'
  assert.deepEqual(amounts(before, after), ['5,000 元', '10,000 元'])
  assert.deepEqual(amounts(after, before), ['10,000 元', '5,000 元'])

  const repeated = '普通款 5,000 元，保证金 5,000 元'
  const changed = '普通款 10,000 元，保证金 5,000 元，附加款 5,000 元'
  assert.deepEqual(decisionNumberChanges(repeated, changed), [{ value: '5,000 元', start: 4, end: 11 }])
  assert.deepEqual(amounts(changed, repeated), ['10,000 元', '5,000 元'])

  const inserted = '渠道 C 满 20,000 元、渠道 A 满 5,000 元、渠道 B 满 10,000 元'
  assert.deepEqual(amounts(before, inserted), [])
  assert.deepEqual(amounts(inserted, before), ['20,000 元'])
})
