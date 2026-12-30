import test from 'node:test'
import assert from 'node:assert/strict'
import { theme } from 'antd'
import { ERP_ACCENTS } from './erpAppearance.mjs'
import { ERP_DARK_PALETTE } from './erpThemePalette.mjs'
import { layoutVariables } from './erpLayoutSpacing.mjs'
import { createERPAntdTheme } from './erpAntdTheme.mjs'

test('表格留白和密度使用独立尺寸基准，主题及 CSS 数值一致', () => {
  const expected = {
    page: 8,
    gap: 6,
    'panel-block': 6,
    'panel-inline': 12,
    'command-block': 5,
    'command-inline': 7,
    'table-header-block': 10,
    'small-cell-inline': 11,
    'editor-cell-inline': 6,
    'pager-block': 8,
    'pager-inline': 10,
    control: 34,
    'standard-row': 52,
    'compact-row': 42,
    'standard-cell-block': 9,
    'compact-cell-block': 4,
  }
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(layoutVariables[`--erp-layout-${key}`], `${value}px`, key)
  }
  for (const density of ['compact', 'standard']) {
    const { Table } = createERPAntdTheme({ isDark: false, accent: ERP_ACCENTS.blue, density }).components
    assert.deepEqual([Table.cellPaddingInline, Table.cellPaddingInlineMD, Table.cellPaddingInlineSM], [11, 11, 11])
    assert.equal(Table.cellPaddingBlockSM, expected[`${density}-cell-block`])
  }
})

test('shared theme preserves desktop controls, phone touch targets and workbench density', () => {
  const baseline = { isDark: false, accent: ERP_ACCENTS.blue, density: 'compact' }
  const desktop = createERPAntdTheme(baseline)
  const phone = createERPAntdTheme({ ...baseline, mobile: true })
  const workbench = createERPAntdTheme({ ...baseline, workbench: true, mobile: true })
  for (const config of [desktop, phone, workbench]) {
    const { paddingInline, paddingInlineSM, paddingInlineLG } = config.components.Button
    assert.deepEqual([paddingInline, paddingInlineSM, paddingInlineLG], [12, 12, 16])
    assert.equal(config.components.Table.cellPaddingBlock, 4)
  }
  assert.equal(theme.getDesignToken(desktop).controlHeight, 34)
  assert.equal(theme.getDesignToken(phone).controlHeight, 46)
  assert.equal(phone.components.Button.controlHeight, 44)
  assert.equal(theme.getDesignToken(phone).fontSize, 16)
  assert.equal(theme.getDesignToken(workbench).controlHeight, 34)
  assert.equal(theme.getDesignToken(workbench).fontSizeSM, theme.getDesignToken(desktop).fontSizeSM)
  assert.equal(theme.getDesignToken(desktop).fontSizeSM, 12)
})

test('theme and density changes do not mutate another entry or its preferences', () => {
  const preferences = Object.freeze({ isDark: false, accent: ERP_ACCENTS.teal, density: 'compact' })
  const compact = createERPAntdTheme(preferences)
  const dark = createERPAntdTheme({ ...preferences, isDark: true, density: 'standard' })
  assert.equal(dark.components.Table.cellPaddingBlock, 9)
  assert.equal(compact.components.Table.cellPaddingBlock, 4)
  assert.notEqual(theme.getDesignToken(compact).colorBgContainer, theme.getDesignToken(dark).colorBgContainer)
  assert.notEqual(compact.components.Button.primaryColor, dark.components.Button.primaryColor)
  assert.deepEqual(createERPAntdTheme(preferences), compact)
})

test('控制台暗色状态标签使用可读的语义文字色，其他主题和业务端保持原值', () => {
  const options = { isDark: true, workbench: true, accent: ERP_ACCENTS.blue, density: 'standard' }
  const tag = createERPAntdTheme(options).components.Tag
  assert.equal(tag.colorError, ERP_DARK_PALETTE.danger)
  assert.equal(tag.purple7, 'var(--erp-visual-closed-text)')
  assert.equal(tag.geekblue7, ERP_DARK_PALETTE.info)
  for (const change of [{ isDark: false }, { workbench: false }]) {
    assert.equal(createERPAntdTheme({ ...options, ...change }).components.Tag, undefined)
  }
})
