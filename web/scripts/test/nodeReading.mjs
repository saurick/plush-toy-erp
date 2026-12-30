import assert from 'node:assert/strict'

export async function readNodeView(ui, label) {
  const controls = ui.container.querySelector('[aria-label="节点查阅方式"]')
  const option = [...controls.querySelectorAll('button')].find((item) => item.textContent === label)
  assert.ok(option, label)
  await ui.act(() => option.click())
  await ui.flush()
  assert.equal(option.getAttribute('aria-pressed'), 'true')
  assert.ok(ui.container.querySelectorAll('[data-node-view] .erp-diagram-view-controls').length <= 1)
}

export async function chooseNodeObject(ui, label, index, count) {
  const trigger = ui.container.querySelector(`[data-node-view] button[aria-label^="${label}："]`)
  await ui.act(() => trigger.click())
  await ui.flush()
  const options = document.querySelectorAll(`[role="dialog"][aria-label="选择${label}"] button[aria-pressed]`)
  assert.equal(options.length, count)
  await ui.act(() => options[index].click())
  await ui.flush()
}
