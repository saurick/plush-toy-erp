import assert from 'node:assert/strict'
import { expect } from 'playwright/test'

export async function openFulfillmentExceptionDirectory(guide) {
  const panel = guide.page().getByRole('region', { name: '流程详情', exact: true })
  if (!await panel.locator('[data-exception-guide]').count()) {
    await guide.locator('.erp-dev-chain__independent button').last().click()
  }
  await expect(panel.getByRole('button', { name: /^异常类型：/u })).toBeVisible()
}

export async function assertFulfillmentDetailGeometry(detail) {
  for (const viewer of await detail.locator('.erp-markdown-mermaid').all()) await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
  const geometry = await detail.evaluate((root) => {
    const rect = (node) => node.getBoundingClientRect()
    const overlaps = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1
    const collisions = []
    const inspect = (nodes, group) => {
      const boxes = [...nodes].filter((node) => rect(node).height > 0).map((node) => ({ name: node.className || node.tagName, box: rect(node) }))
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          if (overlaps(boxes[i].box, boxes[j].box)) collisions.push(`${group}: ${boxes[i].name} / ${boxes[j].name}`)
        }
      }
    }
    inspect(root.children, 'detail blocks')
    for (const node of root.querySelectorAll('.erp-dev-fulfillment-guide__substep-heading, .erp-dev-fulfillment-guide__detail-title')) inspect(node.children, node.className)
    const viewer = root.querySelector('.erp-markdown-mermaid')
    if (viewer) inspect([viewer.querySelector('.erp-markdown-mermaid__toolbar'), viewer.querySelector('.erp-markdown-mermaid__viewport')], 'diagram')
    return {
      width: root.clientWidth,
      scrollWidth: root.scrollWidth,
      collisions,
      clippedNodes: [...root.querySelectorAll('.erp-markdown-mermaid g.node foreignObject')].filter((node) => node.firstElementChild && rect(node.firstElementChild).height > rect(node).height + 2).map((node) => node.textContent),
      diagramOutside: viewer && (rect(viewer).left < rect(root).left - 1 || rect(viewer).right > rect(root).right + 1),
      clippedText: [...root.querySelectorAll('p,dt,dd,h3,summary')].filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent),
    }
  })
  assert.deepEqual(geometry.collisions, [], '环节说明与控件不得重叠')
  assert.deepEqual(geometry.clippedText, [], '处理条件与说明不得挤出容器')
  assert.deepEqual(geometry.clippedNodes, [], '节点文字不得受外层段落行高影响而裁切')
  assert(!geometry.diagramOutside, '长流程应在画布内滚动，不能撑宽详情区域')
  assert(geometry.scrollWidth <= geometry.width + 1, '环节详情不得横向挤出页面')
}

export async function assertFulfillmentChainClickTargets(canvas) {
  await expect(canvas.locator('[data-chain-stage]')).toHaveCount(17)
  const stages = await canvas.locator('[data-chain-stage]').all()
  assert.equal(stages.length, 17)
  const page = canvas.page()
  const detail = page.locator('.app-side-target [aria-label="流程详情"]')
  const close = page.locator('.app-side-target .app-panel-close:visible')
  const initial = stages[0].locator('[data-stage-card]')
  await expect(initial).toHaveAttribute('aria-pressed', 'false')
  await expect(detail).toHaveCount(0)
  await canvas.getByRole('button', { name: '生产超领材料', exact: true }).click()
  await expect(canvas.locator('[data-stage-card][data-selected]')).toHaveCount(0)
  await expect(detail.locator('[data-exception-guide="over_issue"]')).toBeVisible()
  await close.click()
  await expect(detail).toHaveCount(0)
  await expect(initial).toHaveAttribute('aria-pressed', 'false')
  for (const stage of stages) {
    const card = stage.locator('[data-stage-card]')
    await stage.scrollIntoViewIfNeeded()
    const target = await stage.evaluate((node) => {
      const main = node.querySelector('[data-stage-card]')
      const auxiliary = [...node.querySelectorAll('[data-stage-exception]')]
      const box = main.getBoundingClientRect()
      const misses = []
      for (const x of [6, box.width / 4, box.width / 2, box.width * 3 / 4, box.width - 6]) {
        for (const y of [6, box.height / 2, box.height - 6]) {
          const hit = document.elementFromPoint(box.left + x, box.top + y)
          if (hit?.closest('button') !== main || getComputedStyle(hit).cursor !== 'pointer') misses.push({ x, y, target: hit?.className })
        }
      }
      const hitCenter = (element) => {
        const rect = element.getBoundingClientRect()
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest('button')
      }
      return {
        stage: node.dataset.chainStage,
        misses,
        exceptionIndependent: auxiliary.every((button) => hitCenter(button) === button),
        exceptionOutside: auxiliary.every((button) => !main.contains(button) && button.getBoundingClientRect().top >= box.bottom - 0.5 && node.getBoundingClientRect().bottom >= button.getBoundingClientRect().bottom),
        notesClickable: [...main.querySelectorAll('small')].every((note) => hitCenter(note) === main),
      }
    })
    assert.equal(target.misses.length, 0, `${target.stage} 卡片的标题、留白和底部均可点击: ${JSON.stringify(target.misses)}`)
    assert(target.exceptionIndependent, `${target.stage} 异常入口保持独立`)
    assert(target.exceptionOutside, `${target.stage} 异常入口与主按钮分别命中且不越过卡片边界`)
    assert(target.notesClickable, `${target.stage} 说明文字应进入该环节`)
    const box = await card.boundingBox()
    await card.click({ position: { x: box.width - 6, y: box.height - 6 } })
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await expect(card).toHaveAttribute('aria-controls', /.+/u)
    await expect(detail.locator('[data-stage-normal]')).toHaveAttribute('data-stage-normal', target.stage)
    await expect(detail).toHaveCount(1)
    await expect(page.locator('.app-side-layout[data-split-layout="right"]')).toBeVisible()
    const [left, right] = await Promise.all([canvas.boundingBox(), detail.boundingBox()])
    assert(left.x + left.width <= right.x && right.y >= 0 && right.y < page.viewportSize().height / 2, '连续换环节时右栏从首屏开始')
  }
  await expect(canvas.locator('[data-stage-card][data-selected]')).toHaveCount(1)
}

export async function assertFulfillmentViewer(page, canvas) {
  const close = page.locator('.app-side-target .app-panel-close:visible')
  const detail = page.locator('.app-side-target [aria-label="流程详情"]')
  const stage = (number) => canvas.locator('[data-stage-card]').nth(number - 1)
  const control = (name) => canvas.getByRole('button', { name, exact: true })
  const zoom = canvas.locator('[data-diagram-zoom-label]')
  await close.click()
  await expect(stage(11)).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 810 })
  await control('切换订单履约总图为纵向布局').click()
  await expect(canvas.locator('[data-direction="TB"]')).toHaveCount(1)
  await assertFulfillmentChainGeometry(canvas)
  await control('切换订单履约总图为横向布局').click()
  await expect(canvas.locator('[data-direction="LR"]')).toHaveCount(1)
  await control('放大订单履约总图').click()
  await expect(zoom).not.toHaveText('100%')
  const level = await zoom.innerText()
  await stage(17).click()
  await expect(detail.locator('[data-stage-normal]')).toBeVisible()
  await expect(stage(17)).toBeInViewport({ ratio: 0.95 })
  await expect(zoom).toHaveText(level)
  const handle = page.getByRole('slider', { name: '调整右侧面板宽度', exact: true })
  const width = await handle.getAttribute('aria-valuenow')
  await handle.press('ArrowLeft')
  await expect(handle).not.toHaveAttribute('aria-valuenow', width)
  await expect(zoom).toHaveText(level)
  await handle.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', width)
  await close.click()
  await expect(stage(17)).toBeFocused()
  await expect(zoom).toHaveText(level)
  await control('适应订单履约总图全图').click()
  await control('全屏查看订单履约总图').click()
  await expect(canvas.locator(':fullscreen')).toHaveCount(1)
  await stage(3).click()
  await expect(canvas.locator(':fullscreen')).toHaveCount(0)
  await expect(detail.locator('[data-stage-normal="purchasing"]')).toBeVisible()
  await close.click()
  await page.setViewportSize({ width: 390, height: 844 })
  await stage(6).click()
  await expect(page.locator('.app-side-layout[data-split-layout="stack"] [data-stage-normal="incoming_quality"]')).toBeVisible()
  await close.click()
  await expect(stage(6)).toBeFocused()
  await expect(stage(6)).toBeInViewport()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await assertFulfillmentChainGeometry(canvas)
}

export function fulfillmentWireCollisions({ boxes, paths, source, target }) {
  const collisions = new Set()
  for (const path of paths) {
    const tokens = path.d.match(/[MHV]|-?\d+(?:\.\d+)?/gu)
    let x = 0
    let y = 0
    let index = 0
    while (index < tokens.length) {
      const command = tokens[index++]
      if (command === 'M') {
        x = Number(tokens[index++])
        y = Number(tokens[index++])
        continue
      }
      const nx = command === 'H' ? Number(tokens[index++]) : x
      const ny = command === 'V' ? Number(tokens[index++]) : y
      for (const box of boxes) {
        if ([path.from || source, path.to || target].includes(box.key)) continue
        const hit = command === 'H'
          ? y > box.y + 2 && y < box.y + box.height - 2 && Math.max(Math.min(x, nx), box.x + 2) < Math.min(Math.max(x, nx), box.x + box.width - 2)
          : x > box.x + 2 && x < box.x + box.width - 2 && Math.max(Math.min(y, ny), box.y + 2) < Math.min(Math.max(y, ny), box.y + box.height - 2)
        if (hit) collisions.add(`${path.key}:${box.key}`)
      }
      x = nx
      y = ny
    }
  }
  return [...collisions]
}

export async function assertFulfillmentChainGeometry(canvas) {
  // 从窄栏返回桌面时，分栏、查看器与节点各自在 ResizeObserver 中更新。
  await expect.poll(() => canvas.evaluate(async (root) => {
    const map = root.querySelector('.erp-dev-chain__map')
    const svg = map.querySelector('svg')
    const measured = () => [root.clientWidth, root.scrollWidth, map.clientWidth, map.clientHeight, map.dataset.orientation]
    const before = measured()
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    return root.scrollWidth <= root.clientWidth + 1 && before.every((value, i) => measured()[i] === value) &&
      Number(svg.getAttribute('width')) === map.clientWidth && Number(svg.getAttribute('height')) === map.clientHeight
  })).toBe(true)
  const geometry = await canvas.evaluate((root) => {
    const map = root.querySelector('.erp-dev-chain__map')
    const base = map.getBoundingClientRect()
    const stageNodes = [...root.querySelectorAll('[data-chain-stage]')]
    return {
      count: stageNodes.length,
      mapWidth: map.clientWidth,
      horizontal: map.dataset.orientation === 'horizontal',
      scale: base.width / parseFloat(getComputedStyle(map).width),
      height: base.height,
      graphViewers: root.querySelectorAll('[aria-label="订单履约总图画布"]').length,
      conditional: root.querySelectorAll('[data-conditional-wire][data-connection-kind="condition"]').length,
      width: root.clientWidth,
      scrollWidth: root.scrollWidth,
      source: root.querySelector('[data-origin]')?.dataset.chainStage,
      target: root.querySelector('[data-chain-wire="exception-return"]')?.getAttribute('data-return-stage'),
      boxes: [...stageNodes.map((node) => {
        const box = node.querySelector('[data-stage-card]').getBoundingClientRect()
        return { key: node.dataset.chainStage, x: box.x - base.x, y: box.y - base.y, width: box.width, height: box.height }
      }), ...[...root.querySelectorAll('[data-stage-exception]')].map((node) => {
        const box = node.getBoundingClientRect()
        return { key: `${node.dataset.stageException}:exception`, x: box.x - base.x, y: box.y - base.y, width: box.width, height: box.height }
      })],
      paths: [...root.querySelectorAll('path[data-chain-wire]')].map((node) => ({ key: node.getAttribute('data-chain-wire'), d: node.getAttribute('d'), from: node.getAttribute('data-wire-from'), to: node.getAttribute('data-wire-to') })),
      clippedLabels: [...root.querySelectorAll('[data-cable-label]')].filter((node) => {
        const box = node.getBoundingClientRect()
        return box.left < base.left - 1 || box.right > base.right + 1 || node.scrollHeight > node.parentElement.getBoundingClientRect().height + 1
      }).map((node) => node.textContent),
    }
  })
  assert.equal(geometry.count, 17)
  assert.equal(geometry.graphViewers, 1, '共用一张交互总图')
  assert.equal(geometry.conditional, 2, '仅两条首付约定分支')
  assert.equal(geometry.paths.length, 16, '保留全部阅读顺序与约定分支')
  for (const [from, to] of [['incoming_quality', 'cutting_issue'], ['handwork_execute', 'finished_quality'], ['finished_quality', 'finished_inbound'], ['finished_inbound', 'packaging']]) {
    assert(geometry.paths.some((path) => path.from === from && path.to === to), `${from} 到 ${to} 的跨阶段连线不能丢失`)
  }
  if (geometry.mapWidth >= 1100 && geometry.horizontal) assert(geometry.height <= 660, '桌面总览应紧凑展示三个阶段，不把后续阶段推到长页底部')
  assert(geometry.scrollWidth <= geometry.width + 1, '总链不横向挤出页面')
  assert.deepEqual(geometry.clippedLabels, [], '异常条件标签应完整显示')
  for (const box of geometry.boxes) {
    for (const field of ['x', 'y', 'width', 'height']) box[field] /= geometry.scale
  }
  for (const path of geometry.paths.filter((item) => item.key.startsWith('conditional:'))) {
    const start = geometry.boxes.find((box) => box.key === path.from)
    const end = geometry.boxes.find((box) => box.key === path.to)
    assert(geometry.horizontal
      ? Math.abs(start.x - end.x) <= 1 && start.y < end.y
      : Math.abs(start.y - end.y) <= 1 && start.x < end.x, '按约定分支始终对齐来源')
  }
  assert.deepEqual(fulfillmentWireCollisions(geometry), [], '阅读连线不能穿过环节或异常入口')
}
