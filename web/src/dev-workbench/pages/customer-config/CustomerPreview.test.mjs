import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { installTestDOM, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

async function render(prepare) {
  const dom = installTestDOM()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await prepare({
      container,
      update: (element) => act(() => root.render(element)),
    })
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
}

test('customer preview shows the complete primary lists and opens the requested print evidence', async () => {
  const { AssetsPanel } = await import('./AssetsPanel.jsx')
  const { statusText } = await import('./presentation.jsx')
  const { buildCustomerConfigDevOverviewFromSearch } = await import('../../config/devCustomerConfig.mjs')
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  await render(async ({ container, update }) => {
    await update(h(AssetsPanel, overview))
    const menu = container.querySelector('table[aria-label="菜单分组与页面"]')
    assert.equal(menu.querySelectorAll('tbody tr').length, overview.menuSummary.sections.length)
    assert.equal(menu.querySelectorAll('li').length, overview.menuSummary.itemCount)
    assert.equal(menu.querySelectorAll('code').length, 0)
    await act(() => container.querySelector('input[type="checkbox"]').click())
    assert.deepEqual(
      [...menu.querySelectorAll('code')].map((item) => item.textContent),
      overview.menuSummary.sections.flatMap((section) => section.items)
    )
    const choose = async (label) => {
      const tabs = [...container.querySelectorAll('[role="tab"]')]
      assert.equal(tabs.length, 4)
      await act(() => tabs.find((tab) => tab.textContent.startsWith(label)).click())
      assert.equal(container.querySelectorAll('table').length, 1)
      const panel = container.querySelector('[role="tabpanel"]')
      assert.equal(panel.getAttribute('aria-labelledby'), container.querySelector('[aria-selected=true]').id)
      assert(!panel.closest('details'))
    }
    await choose('字段显示')
    assert.equal(container.querySelector('table').getAttribute('aria-label'), '字段显示候选')
    for (const candidate of overview.fieldNumberingSummary.fieldCandidates) {
      for (const value of [candidate.label, candidate.moduleLabel, candidate.decisionLabel, candidate.fieldKeyLabel, candidate.sourceLabel, candidate.note]) {
        assert(container.textContent.includes(value), `field content retained: ${value}`)
      }
    }
    await choose('编号规则')
    assert.equal(container.querySelector('table').getAttribute('aria-label'), '编号规则候选')
    for (const rule of overview.fieldNumberingSummary.numberingRules) {
      for (const value of [rule.label, rule.domain, rule.decisionLabel, rule.unresolvedQuestion]) {
        assert(container.textContent.includes(value), `numbering content retained: ${value}`)
      }
    }
    await choose('打印模板')
    const prints = container.querySelector('table[aria-label="打印模板清单"]')
    assert.equal(prints.querySelectorAll('tbody tr').length, overview.printTemplateSummary.templates.length)
    assert.equal(prints.querySelectorAll('section').length, 0)
    for (const template of overview.printTemplateSummary.templates) {
      const row = prints.querySelector(`tr[data-row-action][title="${template.title}字段依据"]`)
      assert(Boolean(row))
      for (const value of [template.title, template.category, statusText(template.readiness), template.fieldTruthCountLabel, template.fieldRequirementCountLabel, template.factBoundaryLabel]) {
        assert(row.textContent.includes(value), `template summary retained: ${value}`)
      }
      await act(() => row.click())
      const detail = document.querySelector(`section[aria-label="${template.title}字段依据"]`)
      assert(Boolean(detail))
      assert.equal(row.getAttribute('aria-haspopup'), 'dialog')
      assert.equal(prints.querySelectorAll('section').length, 0)
      assert(detail.parentElement.textContent.includes(template.templateKeyLabel))
      for (const value of template.fieldTruth) {
        assert(detail.textContent.includes(value), `template content retained: ${value}`)
      }
      for (const item of template.fieldRequirementItems) {
        for (const value of [item.label, item.requirementKeyLabel, item.sourceLabel, item.boundary]) {
          assert(detail.textContent.includes(value), `template requirement retained: ${value}`)
        }
      }
    }
    assert.match(container.textContent, /不进入产品核心表单/u)
    await update(h(AssetsPanel, {
      ...overview,
      menuSummary: { ...overview.menuSummary, sections: [] },
      fieldNumberingSummary: { ...overview.fieldNumberingSummary, fieldCandidates: [], numberingRules: [] },
      printTemplateSummary: { templates: [] },
    }))
    assert.equal(container.querySelectorAll('table, .erp-dev-customer-menu-item').length, 0)
  })
})

test('configuration and migration guidance are directly readable', async () => {
  const { default: DevStaticGuidance } = await import('../../components/DevStaticGuidance.jsx')
  await render(async ({ container, update }) => {
    await update(h(DevStaticGuidance, { title: '原有说明' }, h('p', null, '原有内容')))
    assert.match(container.textContent, /原有内容/u)
  })
})

test('configuration boundary failures are visible with actual and required values and clear on recovery', async () => {
  const { CustomerConfigReview } = await import('./CustomerConfigReview.jsx')
  const { buildCustomerConfigDevOverviewFromSearch } = await import('../../config/devCustomerConfig.mjs')
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  const boundary = {
    key: 'fixture-boundary',
    label: '候选配置对象范围',
    ok: false,
    valueLabel: '包含未登记对象',
    expectedLabel: '仅允许已登记配置对象',
  }
  const blocked = {
    ...overview,
    customerPackageSummary: { ...overview.customerPackageSummary, boundaries: [boundary] },
  }
  const panel = (nextOverview, activeSection) => h(CustomerConfigReview, {
    route: { overview: nextOverview, activeSection, activeDetail: '', fieldQuery: '', fieldScope: '' },
    operations: { dryRunState: { status: 'idle' } },
  })
  await render(async ({ container, update }) => {
    await update(panel(blocked, 'fields'))
    const alert = container.querySelector('.erp-workbench-notice[role="alert"]')
    assert(alert && !alert.closest('details'))
    for (const text of ['候选配置对象范围', '包含未登记对象', '仅允许已登记配置对象']) {
      assert(alert.textContent.includes(text), `${text} is visible without opening guidance`)
    }
    await update(panel(blocked, 'extensions'))
    assert.match(container.querySelector('[role="alert"]').textContent, /包含未登记对象.*仅允许已登记配置对象/u)
    await update(panel(overview, 'extensions'))
    assert.equal(Boolean(container.querySelector('.erp-workbench-notice[role="alert"]')), false)
  })
})

test('configuration comparison shows paths, record selectors and falsy values from the selected customer', async () => {
  const { DiffPanel } = await import('./DiffPanel.jsx')
  const { buildCustomerConfigFieldRows } = await import('./customerConfigFieldRows.mjs')
  const { buildCustomerConfigDevOverviewFromSearch } = await import('../../config/devCustomerConfig.mjs')
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  const base = overview.customerPackageSummary
  const [module, sameAsDefault, ...otherModules] = base.moduleStates
  const changed = {
    ...base,
    moduleStateOverrideCount: 2,
    moduleStates: [
      { ...module, state: 'read_only', stateLabel: '只读', overridden: true, sourceLabel: '客户包覆盖', reason: '样本原因' },
      { ...sameAsDefault, state: sameAsDefault.defaultState, stateLabel: sameAsDefault.defaultStateLabel, overridden: true },
      ...otherModules,
    ],
  }

  const compare = (source, fieldScope = '') => h(DiffPanel, {
    rows: buildCustomerConfigFieldRows(source),
    route: { activeSection: 'fields', fieldQuery: '', fieldScope },
  })
  await render(async ({ container, update }) => {
    await update(compare({ ...overview, customerPackageSummary: changed }))
    const table = () => container.querySelector('table[aria-label="配置字段及影响"]')
    const values = () => table().querySelector('tbody')
    const locationCodes = (row) => [...row.querySelectorAll('td[data-customer-value-label="配置字段键"] code')]
      .map((node) => node.textContent)
    const previewValue = (row) => row.querySelector('td[data-customer-value-label="客户包预览值"]').textContent
    assert.deepEqual([...table().querySelectorAll('thead th')].map((node) => node.textContent.trim()), [
      '配置字段', '配置字段键', '系统默认值', '客户包预览值', '用途与影响',
    ])
    const row = values().firstElementChild
    assert.equal(row.querySelector('th').firstChild.textContent, module.label)
    assert.deepEqual(locationCodes(row), ['moduleStates[].state', 'moduleKey', module.moduleKey])
    assert.match(row.textContent, /启用enabled只读read_only.*样本原因/u)
    assert(!row.closest('details'))
    const declared = [...values().querySelectorAll('tr')].find((item) => locationCodes(item).includes(sameAsDefault.moduleKey))
    assert(Boolean(declared), 'a separately configured value is shown even if it equals the default')
    assert.equal(declared.querySelector('td[data-customer-value-label="系统默认值"]').textContent, previewValue(declared))

    const reference = buildCustomerConfigDevOverviewFromSearch('customer=reference-customer')
    await update(compare(reference))
    assert.doesNotMatch(values().textContent, /样本原因/u)
    const override = [...values().querySelectorAll('tr')].find((item) => item.textContent.includes('supplier_type'))
    assert.deepEqual(locationCodes(override), [
      'fieldPolicyOverrides[].visible', 'surfaceKey', 'suppliers.default', 'fieldKey', 'supplier_type',
    ])
    assert.equal(previewValue(override), '隐藏false')
    await update(compare(reference, 'all'))
    const inherited = [...values().querySelectorAll('tr')].find((item) => item.textContent.includes('expected_ship_date'))
    assert.equal(previewValue(inherited), '沿用系统默认true')
  })
})

test('声明表原样呈现长数组，续行不占分页条数，短值在原列内', async () => {
  const { default: DeclarationTable } = await import('./CustomerConfigDeclarationTable.jsx')
  const list = Array.from({ length: 60 }, (_, i) => `group.${i}`)
  const rows = Array.from({ length: 51 }, (_, index) => ({
    sourcePath: 'example',
    path: `part.${index}`,
    conditions: [],
    value: index ? 'false' : JSON.stringify(list),
    itemCount: index ? undefined : list.length,
  }))
  await render(async ({ container, update }) => {
    await update(h(DeclarationTable, { sources: ['example'], rows }))
    const values = container.querySelectorAll('td[data-customer-value-label="声明值"]')
    assert.equal(values.length, 50)
    assert.match(values[0].textContent, /60 项/u)
    const continuation = values[0].closest('tr').nextElementSibling.querySelector('td')
    assert.equal(continuation.colSpan, 4)
    assert.equal(continuation.querySelector('code').textContent, rows[0].value)
    assert.equal(values[1].querySelector('code').textContent, 'false')
    assert.match(container.querySelector('.app-pagination').textContent, /共 51 条/u)
  })
})
