import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { fulfillmentSingleRowWidth } from '../../src/dev-workbench/config/devFulfillmentChain.mjs'
import { measureDiagramFit } from './diagramFitMeasurements.mjs'

export async function openFulfillmentExceptionDirectory(guide) {
  const panel = guide.page().getByRole('region', { name: '流程详情', exact: true })
  if (!await panel.locator('[data-exception-guide]').count()) {
    await guide.locator('.erp-dev-chain__independent button').last().click()
  }
  await expect(panel.getByRole('button', { name: /^异常类型：/u })).toBeVisible()
}

export async function assertFulfillmentDetailGeometry(detail) {
  for (const viewer of await detail.locator('.erp-markdown-mermaid').all()) await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
  await expect.poll(() => detail.evaluate(async (root) => {
    const size = () => [root.clientWidth, root.clientHeight, root.scrollWidth, root.scrollHeight].join('/')
    const before = size()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return before === size() && root.scrollWidth <= root.clientWidth + 1 ? 'stable' : size()
  }), { message: '环节图及所选节点的详情应完成排布且无横向溢出' }).toBe('stable')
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
  const map = canvas.locator('.erp-dev-chain__map')
  const checkOrientation = async (orientation) => {
    await expect(map).toHaveAttribute('data-orientation', orientation)
    await assertFulfillmentChainGeometry(canvas)
  }
  const checkFit = async () => {
    await expect.poll(async () => {
      const fit = await canvas.evaluate(measureDiagramFit)
      return fit.some((item) => item.layer.endsWith('/content')) && fit.every((item) => !item.error)
    }, { message: '适应全图后图纸和全部环节居中可见，小字可以放大' }).toBe(true)
  }
  await page.setViewportSize({ width: 3840, height: 2160 })
  await expect(map).toHaveAttribute('data-single-row', 'true')
  await checkOrientation('horizontal')
  await checkFit()
  await stage(11).click()
  await expect(detail).toBeVisible()
  await expect(map).not.toHaveAttribute('data-single-row', 'true')
  await checkOrientation('horizontal')
  await close.click()
  await expect(map).toHaveAttribute('data-single-row', 'true')
  await expect(stage(11)).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await checkOrientation('vertical')
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 810 })
    await checkOrientation('horizontal')
    await checkFit()
  }
  await control('切换订单履约总图为纵向布局').click()
  await expect(canvas.locator('[data-direction="TB"]')).toHaveCount(1)
  await checkOrientation('vertical')
  await control('切换订单履约总图为横向布局').click()
  await expect(canvas.locator('[data-direction="LR"]')).toHaveCount(1)
  await checkOrientation('horizontal')
  await checkFit()
  const fitted = parseFloat(await zoom.innerText())
  await control('放大订单履约总图').click()
  await expect.poll(async () => parseFloat(await zoom.innerText())).toBeGreaterThan(fitted)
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
  await checkOrientation('horizontal')
  await expect(stage(17)).toBeInViewport({ ratio: 0.95 })
  await handle.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', width)
  await close.click()
  await expect(stage(17)).toBeFocused()
  await expect(zoom).toHaveText(level)
  await control('缩小订单履约总图').click()
  await expect.poll(async () => parseFloat(await zoom.innerText())).toBeLessThan(parseFloat(level))
  await control('适应订单履约总图全图').click()
  await checkFit()
  await control('全屏查看订单履约总图').click()
  await expect(canvas.locator(':fullscreen')).toHaveCount(1)
  await stage(3).click()
  await expect(canvas.locator(':fullscreen')).toHaveCount(0)
  await expect(detail.locator('[data-stage-normal="purchasing"]')).toBeVisible()
  await close.click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(canvas.locator('[data-direction="LR"]')).toHaveCount(1)
  await checkOrientation('horizontal')
  await control('切换订单履约总图为纵向布局').click()
  await checkOrientation('vertical')
  await stage(6).click()
  await expect(page.locator('.app-side-layout[data-split-layout="stack"] [data-stage-normal="incoming_quality"]')).toBeVisible()
  await close.click()
  await expect(stage(6)).toBeFocused()
  await expect(stage(6)).toBeInViewport()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await checkOrientation('vertical')
  await control('切换订单履约总图为横向布局').click()
  await checkOrientation('horizontal')
  await checkFit()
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

export function assertHorizontalFulfillment(main, stages, paths, width) {
  assert.equal(main.length, 15)
  const wires = paths.filter(({ kind }) => kind === 'main')
  assert.equal(wires.length, 14)
  const center = (box) => box.y + box.height / 2
  const rows = []
  for (const key of main) {
    const y = center(stages[key])
    const row = rows.at(-1)
    if (!row || Math.abs(y - row.y) > 2) {
      if (row) assert(y > row.y, `${key} 所在阶段须排在上一阶段下方`)
      rows.push({ y, first: key, count: 1 })
    } else {
      row.count += 1
    }
  }
  const single = width >= fulfillmentSingleRowWidth
  assert.deepEqual(
    rows.map(({ count }) => count),
    single ? [15] : [4, 6, 5],
    single ? '宽图的十五个主线环节须共轴' : '履约主线须按三个阶段分行')
  for (const [index, to] of main.entries()) {
    if (!index) continue
    const from = main[index - 1]
    const a = stages[from]
    const b = stages[to]
    const wire = wires.find((edge) => edge.from === from && edge.to === to)
    assert(wire, `缺少 ${from} 到 ${to} 的阅读连线`)
    if (rows.some(({ first }) => first === to)) {
      assert.match(wire.d, /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?(?: [HV] -?\d+(?:\.\d+)?)+$/u, `${wire.key} 应为正交换行线`)
      const tokens = wire.d.split(' ')
      const lastVertical = tokens.lastIndexOf('V')
      assert(lastVertical > 0 && Number(tokens[lastVertical + 1]) > Number(tokens[2]),
        `${wire.key} 应从上一阶段向下接入下一阶段`)
      continue
    }
    assert(Math.abs(center(a) - center(b)) <= 1, `${from} 和 ${to} 应在同一阶段主轴上`)
    assert(a.x + a.width < b.x, `${from} 到 ${to} 须从左到右留出连线通道`)
    const line = /^M ([\d.]+) ([\d.]+) H ([\d.]+)$/u.exec(wire.d)
    assert(line, `${wire.key} 应为单段水平线`)
    const [x, y, end] = line.slice(1).map(Number)
    assert(Math.abs(y - center(a)) <= 1 && Math.abs(y - center(b)) <= 1 && Math.abs(x - a.x - a.width) <= 1 &&
      x < end && Math.abs(end - (b.x - 3)) <= 1, `${wire.key} 应从主轴直达下一张卡片`)
  }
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
      main: stageNodes.filter((node) => !node.hasAttribute('data-conditional')).map((node) => node.dataset.chainStage),
      stages: Object.fromEntries(stageNodes.map((node) => {
        const box = node.getBoundingClientRect()
        return [node.dataset.chainStage, { x: box.x - base.x, y: box.y - base.y, width: box.width, height: box.height, naturalWidth: parseFloat(getComputedStyle(node).width) }]
      })),
      horizontal: map.dataset.orientation === 'horizontal',
      sheetWidth: map.clientWidth,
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
      paths: [...root.querySelectorAll('path[data-chain-wire]')].map((node) => ({ key: node.getAttribute('data-chain-wire'), kind: node.dataset.connectionKind, d: node.getAttribute('d'), from: node.getAttribute('data-wire-from'), to: node.getAttribute('data-wire-to') })),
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
  if (geometry.horizontal) assert(geometry.height <= 660, '桌面总览应紧凑展示三个阶段，不把后续阶段推到长页底部')
  assert(geometry.scrollWidth <= geometry.width + 1, '总链不横向挤出页面')
  assert.deepEqual(geometry.clippedLabels, [], '异常条件标签应完整显示')
  for (const box of [...geometry.boxes, ...Object.values(geometry.stages)]) {
    for (const field of ['x', 'y', 'width', 'height']) box[field] /= geometry.scale
  }
  if (geometry.horizontal) {
    assertHorizontalFulfillment(geometry.main, geometry.stages, geometry.paths, geometry.sheetWidth)
    // 直接取缩放前的布局值，避免在 120% 下用变换后的两个浮点数反算边界。
    const minWidth = Math.min(...geometry.main.map((key) => geometry.stages[key].naturalWidth))
    assert(minWidth >= 130, `主线卡片应保留可读的原始宽度，图纸 ${geometry.sheetWidth}px，最小卡宽 ${minWidth}px`)
  }
  for (const path of geometry.paths.filter((item) => item.key.startsWith('conditional:'))) {
    const segment = /^M ([\d.]+) ([\d.]+) ([VH]) ([\d.]+)$/u.exec(path.d)
    assert(segment, `${path.key} 应为一条直线`)
    const [, x, y, axis, endCoordinate] = segment
    assert(geometry.horizontal
      ? axis === 'V' && Number(y) < Number(endCoordinate)
      : axis === 'H' && Number(x) < Number(endCoordinate), `${path.key} 应从来源指向条件分支`)
    const start = geometry.boxes.find((box) => box.key === path.from)
    const end = geometry.boxes.find((box) => box.key === path.to)
    assert(geometry.horizontal
      ? Math.abs(start.x - end.x) <= 1 && start.y < end.y
      : Math.abs(start.y - end.y) <= 1 && start.x < end.x, '按约定分支始终对齐来源')
  }
  assert.deepEqual(fulfillmentWireCollisions(geometry), [], '阅读连线不能穿过环节或异常入口')
}
