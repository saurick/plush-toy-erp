import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ERP_ACCENTS,
  ERP_FORM_DISPLAY_OPTIONS,
  ERP_LIST_OPERATION_LAYOUT_OPTIONS,
  normalizeERPAppearance,
  readERPAppearance,
} from './erpAppearance.mjs'
import { ERP_DARK_PALETTE } from './erpThemePalette.mjs'
import appearanceContract from '../../../../server/internal/biz/admin_erp_appearance.json' with { type: 'json' }

test('appearance palette covers every allowed account accent', () => {
  assert.deepEqual(Object.keys(ERP_ACCENTS), appearanceContract.accents)
  assert.equal(appearanceContract.defaults.accent, 'blue')
})

test('long form display uses the shared allowed values and defaults to all', () => {
  assert.deepEqual(ERP_FORM_DISPLAY_OPTIONS.map(({ value }) => value), appearanceContract.form_displays)
  for (const formDisplay of [undefined, null, '', 'tabs', ' section ']) {
    assert.equal(normalizeERPAppearance({ formDisplay }).formDisplay, 'all')
  }
  assert.equal(normalizeERPAppearance({ formDisplay: 'section' }).formDisplay, 'section')
})

test('list operations use the shared layout options and default old accounts to the top', () => {
  assert.deepEqual(ERP_LIST_OPERATION_LAYOUT_OPTIONS.map(({ value }) => value), appearanceContract.list_operation_layouts)
  for (const listOperationLayout of [undefined, null, '', 'left', ' side ']) {
    assert.equal(normalizeERPAppearance({ listOperationLayout }).listOperationLayout, 'top')
  }
  assert.equal(normalizeERPAppearance({ listOperationLayout: 'side' }).listOperationLayout, 'side')
})

test('appearance recovers from stale or unavailable storage without losing valid preferences', () => {
  for (const value of [
    null,
    false,
    'old-theme',
    { accent: '__proto__', density: 'wide', tableLines: 'bordered' },
  ]) {
    assert.deepEqual(normalizeERPAppearance(value), {
      accent: 'blue',
      density: 'compact',
      tableLines: 'grid',
      formDisplay: 'all',
      listOperationLayout: 'top',
    })
  }
  for (const storage of [
    undefined,
    { getItem: () => '{broken' },
    {
      getItem() {
        throw new Error('blocked')
      },
    },
  ]) {
    assert.deepEqual(readERPAppearance(storage), {
      accent: 'blue',
      density: 'compact',
      tableLines: 'grid',
      formDisplay: 'all',
      listOperationLayout: 'top',
    })
  }
  assert.deepEqual(
    readERPAppearance({
      getItem: () => '{"accent":"purple","density":"compact"}',
    }),
    { accent: 'purple', density: 'compact', tableLines: 'grid', formDisplay: 'all', listOperationLayout: 'top' }
  )
  assert.deepEqual(
    readERPAppearance({
      getItem: () =>
        '{"accent":"pink","density":"compact","tableLines":"grid"}',
    }),
    { accent: 'pink', density: 'compact', tableLines: 'grid', formDisplay: 'all', listOperationLayout: 'top' }
  )
  assert.deepEqual(
    normalizeERPAppearance({ accent: 'green', tableLines: false }),
    { accent: 'green', density: 'compact', tableLines: 'grid', formDisplay: 'all', listOperationLayout: 'top' }
  )
})

test('appearance keeps saved density and line choices when product defaults change', () => {
  for (const density of ['standard', 'compact']) {
    for (const tableLines of ['simple', 'grid']) {
      const saved = { accent: 'purple', density, tableLines, formDisplay: 'all', listOperationLayout: 'top' }
      assert.deepEqual(normalizeERPAppearance(saved), saved)
      assert.deepEqual(
        readERPAppearance({ getItem: () => JSON.stringify(saved) }),
        saved
      )
    }
  }
  assert.deepEqual(normalizeERPAppearance({ density: 'standard' }), {
    accent: 'blue',
    density: 'standard',
    tableLines: 'grid',
    formDisplay: 'all',
    listOperationLayout: 'top',
  })
})

test('every accent supplies readable primary button text and link colors', () => {
  const luminance = (hex) => {
    const rgb = hex
      .replace('#', '')
      .match(/../g)
      .map((v) => parseInt(v, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
  }
  const contrast = (a, b) =>
    (Math.max(luminance(a), luminance(b)) + 0.05) /
    (Math.min(luminance(a), luminance(b)) + 0.05)
  for (const [name, accent] of Object.entries(ERP_ACCENTS)) {
    assert.ok(
      contrast(accent.onPrimary, accent.primary) >= 4.5,
      `${name}: primary button`
    )
    assert.ok(
      contrast(accent.onPrimary, accent.hover) >= 4.5,
      `${name}: hovered primary button`
    )
    assert.ok(contrast(accent.strong, '#ffffff') >= 4.5, `${name}: light link`)
    assert.ok(
      contrast(accent.dark, ERP_DARK_PALETTE.surface) >= 4.5,
      `${name}: dark link`
    )
    assert.ok(
      contrast(ERP_DARK_PALETTE.onAccent, accent.dark) >= 4.5,
      `${name}: dark primary button`
    )
    assert.ok(
      contrast(ERP_DARK_PALETTE.onAccent, accent.darkHover) >= 4.5,
      `${name}: hovered dark primary button`
    )
  }
})
