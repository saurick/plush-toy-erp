import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../../config/devBusinessChainDesign.mjs'
import { useBusinessChainReading, CHAIN_EXPLORER_READING_KEY as readingKey } from './useBusinessChainReading.mjs'

const library = buildBusinessChainDesignLibrary(catalog)

test('链路只恢复本标签阅读位置，损坏时按当前目录重新显示全图', async (t) => {
  const harness = await createReactTestHarness(t)
  let value
  function Probe({ range }) {
    value = useBusinessChainReading(library, range)
    return null
  }
  const render = (key, range) => harness.render(h(Probe, { key, range }))
  const storage = window.sessionStorage
  storage.setItem(readingKey, '{broken')
  await render(1)
  assert.equal(value[0].presentation.mode, 'overview')
  assert.equal(value[0].map.chainKey, 'all')
  await render(2, 'sales_to_production')
  assert.equal(value[0].presentation.mode, 'all')
  await harness.act(() => value[1]((view) => ({ ...view, presentation: { ...view.presentation, direction: 'TB' } })))
  await render(3)
  assert.equal(value[0].map.chainKey, 'sales_to_production')
  assert.equal(value[0].presentation.direction, 'TB')
  assert.equal(window.localStorage.getItem(readingKey), null)
})
