import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { createDevFlowStateObservatoryScenarios } from './devFlowStateObservatoryScenarios.mjs'

test('dev flow state observatory covers its read-only desktop journeys', () => {
  const scenarios = createDevFlowStateObservatoryScenarios({
    assert,
    assertNoHorizontalOverflow: async () => {},
    expectText: async () => {},
  })

  assert.deepEqual(
    scenarios.map((scenario) => ({
      name: scenario.name,
      path: scenario.path,
      viewport: scenario.viewport,
    })),
    [
      {
        name: 'dev-flow-state-observatory-desktop-light',
        path: '/__dev/status-flows?view=chain&chain=all',
        viewport: { width: 1440, height: 900 },
      },
      { name: 'dev-order-role-flow-desktop', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-exception-selector-width', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-material-lifecycle-bom-references-desktop', path: '/__dev/business-rules?flow=master.lifecycle&rule_action=material', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-rules-navigation-desktop', path: '/__dev/status-flows', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-rules-selection-recovery-desktop', path: '/__dev/business-rules', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-rules-context-return-desktop', path: '/__dev/status-flows?flow_stage=incoming_quality&flow_substep=inbound&flow_role=warehouse', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-chain-navigation-desktop', path: '/__dev/status-flows', viewport: { width: 1440, height: 900 } },
      { name: 'dev-business-node-lookup-desktop', path: '/__dev/status-flows', viewport: { width: 1440, height: 900 } },
      { name: 'dev-navigation-in-context', path: '/__dev/task-handling?stage=material_inbound', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-modeling-views-1920', path: '/__dev/flow-explorer?scene=purchase_to_inventory', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-modeling-views-390', path: '/__dev/flow-explorer?scene=purchase_to_inventory', viewport: { width: 390, height: 844 } },
      { name: 'dev-flow-explorer-step-location', path: '/__dev/flow-explorer?scene=purchase_to_inventory', viewport: { width: 1366, height: 768 } },
      { name: 'dev-production-packaging-contract', path: '/__dev/flow-explorer?scene=production_to_inventory&stage=pack', viewport: { width: 1536, height: 864 } },
      { name: 'dev-business-modeling', path: '/__dev/flow-explorer?scene=production_to_inventory&stage=receive', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-scenes', path: '/__dev/flow-explorer?scene=production_to_inventory', viewport: { width: 1536, height: 864 } },
      { name: 'dev-approval-wire-selection', path: '/__dev/flow-explorer?library=all&node=step%3Apurchase_receipt%3Acreates_fact_draft%3Apurchase_quality&page=1', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-composition', path: '/__dev/flow-explorer?library=all', viewport: { width: 1440, height: 900 } },
      { name: 'dev-flow-explorer-export-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-reading-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-overview-lanes-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-production-routing', path: '/__dev/flow-explorer?chain=production_to_inventory', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-explorer-dense-fit', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 874 } },
      { name: 'dev-flow-explorer-single-chain-layer-focus', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 960 } },
      { name: 'dev-flow-explorer-required-handoffs', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1280, height: 900 } },
      { name: 'dev-flow-explorer-navigation-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-chain-map-desktop', path: '/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', viewport: { width: 1440, height: 900 } },
      { name: 'dev-business-chain-design-fullscreen-desktop', path: '/__dev/flow-explorer?chain=sales_to_production', viewport: { width: 1440, height: 900 } },
      { name: 'dev-flow-explorer-approval-outlets', path: '/__dev/flow-explorer?chain=sales_to_production', viewport: { width: 1280, height: 720 } },
      { name: 'dev-business-chain-map-fit-width-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-chain-design-viewport-desktop', path: '/__dev/flow-explorer?chain=all', viewport: { width: 1440, height: 900 } },
      { name: 'dev-business-chain-design-mainline-desktop', path: '/__dev/flow-explorer?chain=sales_to_production', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-chain-design-desktop', path: '/__dev/flow-explorer?chain=purchase_to_inventory', viewport: { width: 1440, height: 900 } },
      { name: 'dev-finance-prototype-alignment', path: '/__dev/status-flows?flow_tab=finance', viewport: { width: 1280, height: 720 } },
      { name: 'dev-finance-rules-reading-desktop', path: '/__dev/business-rules?view=finance_rules&finance_rule=sources', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-relations-desktop', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-finished-quality-responsibility', path: '/__dev/status-flows?view=chain&chain=all&flow_stage=finished_quality&flow_substep=passed', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-mermaid-print-readability', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-mermaid-state-rule-coverage', path: '/__dev/business-rules?view=states', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-mermaid-definition-coverage', path: '/__dev/business-rules?view=processes', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-mermaid-business-interaction', path: '/__dev/business-rules?view=states&flow=source.engineering_material_request', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-business-chain-reading-and-export', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-state-invalid-links', path: '/__dev/status-flows?view=tracking&chain=all&task_id=21', viewport: { width: 1440, height: 900 } },
      { name: 'dev-flow-state-details-desktop-light', path: '/__dev/status-flows?view=chain&chain=all', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-finance-date-example', path: '/__dev/business-rules?view=finance_rules&finance_rule=terms', viewport: { width: 1440, height: 900 } },
      { name: 'dev-flow-rules-complete', path: '/__dev/status-flows?view=states&flow=process.instance', viewport: { width: 1920, height: 1080 } },
      { name: 'dev-flow-action-rules-desktop-light', path: '/__dev/status-flows?view=states&flow=workflow.task', viewport: { width: 1920, height: 1080 } },
    ]
  )
  assert.equal(typeof scenarios[0].beforeNavigate, 'function')
  assert.equal(typeof scenarios[0].verify, 'function')
  assert.equal(Object.hasOwn(scenarios[0], 'themeMode'), false)
  assert.equal(Object.hasOwn(scenarios[0], 'auth'), false)
})

test('dev flow state observatory has no mobile, dark, screenshot, density or keyboard contract', () => {
  const source = readFileSync(
    new URL('./devFlowStateObservatoryScenarios.mjs', import.meta.url),
    'utf8'
  )

  assert.doesNotMatch(source, /mobile|themeMode|\.screenshot\s*\(/u)
  assert.doesNotMatch(
    source,
    /keyboard\.press|cardCount|documentHeight|scrollHeight/u
  )
  assert.match(source, /assertNoHorizontalOverflow/u)
})
