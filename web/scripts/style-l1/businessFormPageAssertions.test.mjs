import assert from 'node:assert/strict'
import test from 'node:test'
import { assertSharedLineActions, assertSharedLineTableSurface } from './businessFormPageAssertions.mjs'

test('未识别任何明细结构时外观回归失败', async () => {
  await assert.rejects(() => assertSharedLineTableSurface({ evaluate: async () => ({ tables: [], cards: 0, empty: 0 }) }), /必须识别共享表格/u)
})

test('联系人表即使隐藏列头也不能绕过共享组件检查', async () => {
  const editor = { evaluate: async () => ({ tables: [{ label: '客户联系人', shared: false, headers: [] }], cards: 0, empty: 0 }) }
  await assert.rejects(() => assertSharedLineTableSurface(editor), /必须通过 BusinessLineTable/u)
})

test('手机卡片和明确空态属于可识别的明细结构', async () => {
  for (const surface of [{ tables: [], cards: 1, empty: 0 }, { tables: [], cards: 0, empty: 1 }]) {
    assert.equal((await assertSharedLineTableSurface({ evaluate: async () => surface })).length, 0)
  }
})

test('标题和表格之间的额外容器间距会使回归失败', async () => {
  const editor = { evaluate: async () => ({ cards: 0, empty: 0, tables: [{ shared: true, label: '客户联系人', frame: { border: '1px', radius: '6px' }, headerGap: 12, headers: [{ text: '联系人' }] }] }) }
  await assert.rejects(() => assertSharedLineTableSurface(editor), /标题与明细表直接贴合/u)
})

test('录入表头按实际密度核对上下留白，拒绝旧值、串用密度和横向覆盖', async () => {
  const check = (density, padding) => assertSharedLineTableSurface({ evaluate: async () => ({
    tables: [{
      shared: true,
      density,
      label: '材料明细',
      headerGap: 0,
      frame: { border: '1px', radius: '6px' },
      headers: [{
        text: '序号',
        height: 40,
        border: '1px',
        padding,
        background: 'rgb(247, 249, 248)',
        expectedBackground: '#f7f9f8',
        fontSize: '12px',
        expectedFontSize: '12px',
      }],
    }],
  }) })
  for (const [density, expected, wrong] of [['standard', 9, 4], ['compact', 4, 9]]) {
    await check(density, `${expected}px 6px`)
    for (const padding of ['8px 6px', `${wrong}px 6px`, `${expected}px 11px`]) {
      await assert.rejects(check(density, padding), /密度内边距/u)
    }
  }
  await assert.rejects(check(undefined, '9px 6px'), /缺少有效密度/u)
})

test('同名移除按钮未接入共享组件时行操作回归失败', async () => {
  const editor = { evaluate: async () => [{ label: '移除行', outlined: true, danger: true, height: 34, touch: false }] }
  await assert.rejects(() => assertSharedLineActions(editor), /行操作复用共享按钮/u)
})
