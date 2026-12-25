export async function assertMobileFilterSummary({ assert, trigger }) {
  const geometry = await trigger.evaluate((node) => {
    const controls = node.closest('.mobile-task-list-toolbar, .mobile-progress-controls, .mobile-workflow-tracking-controls')
    const box = controls.getBoundingClientRect()
    return {
      height: box.height,
      label: node.querySelector('.mobile-filter-trigger__label').textContent,
      count: Number(node.querySelector('.erp-control-count')?.textContent),
      extraRows: controls.querySelectorAll('.mobile-applied-filters').length,
    }
  })
  assert.equal(geometry.extraRows, 0, '已选条件合入筛选入口，不增加标签行')
  assert.equal(geometry.label, '筛选', '有条件时入口仍显示筛选')
  assert(geometry.count > 0, '入口显示额外条件总数')
  assert(geometry.height <= 160, `查询区保持紧凑：${JSON.stringify(geometry)}`)
}

export async function assertMobileFilterClearControl({ assert, trigger, active = true }) {
  const group = trigger.locator('..')
  const clear = group.locator('.mobile-filter-clear')
  assert.equal(await clear.count(), Number(active), '仅在有条件时显示右侧清空图标')
  assert.equal(await group.locator('button button').count(), 0)
  assert.equal(await group.getAttribute('role'), 'group')
  if (!active) return
  const geometry = await group.evaluate((node) => {
    const rect = (element) => element?.getBoundingClientRect().toJSON()
    return {
      group: rect(node),
      trigger: rect(node.querySelector('.mobile-filter-trigger')),
      clear: rect(node.querySelector('.mobile-filter-clear')),
      neighbor: rect(node.previousElementSibling),
      viewportWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  assert(geometry.trigger.width >= 44 && geometry.trigger.height >= 44 && geometry.clear.width >= 44 && geometry.clear.height >= 44, JSON.stringify(geometry))
  assert(Math.abs(geometry.clear.left - geometry.trigger.right) <= 1 && Math.abs(geometry.clear.top - geometry.trigger.top) <= 1, '筛选与取消并排、独立且对齐')
  assert(geometry.group.left >= 0 && geometry.group.right <= geometry.viewportWidth && geometry.overflow <= 1, JSON.stringify(geometry))
  if (geometry.neighbor) {
    const center = (box) => (box.top + box.bottom) / 2
    assert(geometry.neighbor.right <= geometry.group.left && Math.abs(center(geometry.neighbor) - center(geometry.group)) <= 1,
      `筛选与同行控件不重叠并垂直居中：${JSON.stringify(geometry)}`)
  }
}
