import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

// Chromium 保留原生触摸注入；WebKit 的多指事件只验证处理逻辑，报告单独标记。
export async function createMobileTouchSession(page) {
  const browser = page.context().browser().browserType().name()
  if (browser === 'chromium') {
    const client = await page.context().newCDPSession(page)
    await client.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 2,
    })
    page.__styleL1TouchBackend = 'chromium-native-cdp'
    return client
  }
  assert.equal(browser, 'webkit', '手势驱动只支持明确登记的浏览器')
  page.__styleL1TouchBackend = 'webkit-dom-touch-events'
  let state
  return {
    async send(method, { type, touchPoints = [] }) {
      assert.equal(method, 'Input.dispatchTouchEvent')
      state ||= await page.evaluateHandle(() => ({ target: null, points: [] }))
      await page.evaluate(
        ({ state, type, points }) => {
          const names = {
            touchStart: 'touchstart',
            touchMove: 'touchmove',
            touchEnd: 'touchend',
            touchCancel: 'touchcancel',
          }
          if (!names[type]) throw new Error(`未知触摸事件: ${type}`)
          if (!state.points.length && points.length) {
            state.target = document.elementFromPoint(points[0].x, points[0].y)
          }
          if (!state.target) throw new Error('触摸起点必须命中页面元素')
          const touch = (point) => ({
            identifier: point.id,
            target: state.target,
            clientX: point.x,
            clientY: point.y,
            pageX: point.x + scrollX,
            pageY: point.y + scrollY,
          })
          const changed =
            type === 'touchEnd' || type === 'touchCancel'
              ? state.points.filter(
                  (old) => !points.some((next) => next.id === old.id)
                )
              : points
          const touches = points.map(touch)
          const event = new Event(names[type], {
            bubbles: true,
            cancelable: true,
          })
          Object.defineProperties(event, {
            touches: { value: touches },
            targetTouches: { value: touches },
            changedTouches: { value: changed.map(touch) },
          })
          state.target.dispatchEvent(event)
          state.points = points
        },
        { state, type, points: touchPoints }
      )
    },
    async detach() {
      await state?.dispose()
    },
  }
}

// WebKit 的合成 TouchEvent 不会触发 Pointer Events，改用浏览器鼠标验证同一条拖动路径。
export async function assertMobileSheetDismiss(page, dialog, { longList = false } = {}) {
  const handle = dialog.locator('.mobile-bottom-sheet-handle')
  await handle.waitFor()
  await waitForFiniteAnimations(page)
  const top = await handle.boundingBox()
  const x = Math.round(top.x + top.width / 2)
  const y = Math.round(top.y + 11)
  assert(top.height >= 44 && await handle.evaluate((node) => {
    const grip = getComputedStyle(node, '::before')
    return parseFloat(grip.width) >= 32 && parseFloat(grip.height) >= 4
  }), '标题区和短横线清晰可拖')
  const close = await dialog.getByRole('button', { name: '关闭', exact: true }).boundingBox()
  assert(close.width >= 44 && close.height >= 44 && close.y - top.y + close.height / 2 <= 44,
    '关闭按钮靠近标题首行，不随下方说明移动')
  const touch = page.context().browser().browserType().name() === 'chromium'
    ? await createMobileTouchSession(page) : null
  if (!touch) page.__styleL1TouchBackend = 'webkit-mouse'
  const send = (type, pointY) => touch.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: pointY === undefined ? [] : [{ x, y: pointY, id: 1 }],
  })
  const pull = async (distance, cancel = false) => {
    if (touch) {
      await send('touchStart', y)
      for (const part of [0.25, 0.5, 0.75, 1]) await send('touchMove', y + distance * part)
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + distance, { steps: 4 })
    }
    // 触摸命令返回时浏览器可能还没派发最后一个合并的 pointermove。
    await expect.poll(async () => Math.abs((await handle.boundingBox()).y - top.y - distance), {
      message: '松手前面板跟随手指移动',
      timeout: 1500,
    }).toBeLessThanOrEqual(2)
    if (touch) await send(cancel ? 'touchCancel' : 'touchEnd')
    else await page.mouse.up()
  }
  try {
    if (longList) {
      const list = dialog.locator('.app-panel-body')
      const area = await list.boundingBox()
      assert(await list.evaluate((node) => node.scrollHeight > node.clientHeight))
      const readScroll = () => list.evaluate((node) => node.scrollTop)
      const initialScroll = await readScroll()
      if (touch) {
        const scroll = async (direction) => {
          const from = Math.round(area.y + area.height * (direction < 0 ? 0.8 : 0.2))
          await send('touchStart', from)
          for (const dy of [16, 44, 76, 120]) await send('touchMove', from + dy * direction)
          // 停住再松手，避免上滑的惯性混入反向手势。
          await page.waitForTimeout(150)
          await send('touchEnd')
        }
        await scroll(-1)
        await expect.poll(readScroll).toBeGreaterThan(initialScroll)
        const scrolled = await readScroll()
        await scroll(1)
        await expect.poll(readScroll).toBeLessThan(scrolled)
      } else {
        await list.getByRole('button').last().scrollIntoViewIfNeeded()
        await expect.poll(readScroll).toBeGreaterThan(initialScroll)
      }
      assert.ok(Math.abs((await handle.boundingBox()).y - top.y) < 1, '正文独立滚动，标题不动')
      if (touch) {
        await pull(124, true)
        await waitForFiniteAnimations(page)
        assert.ok(Math.abs((await handle.boundingBox()).y - top.y) < 1, '中断长拉仍回弹')
      }
    }
    await pull(20)
    await waitForFiniteAnimations(page)
    assert.ok(Math.abs((await handle.boundingBox()).y - top.y) < 1, '轻拉后回弹')
    await pull(124)
    await dialog.waitFor({ state: 'hidden' })
  } finally {
    await touch?.detach()
  }
}

export async function pullToRefresh(page, scroll) {
  const indicator = scroll.getByTestId('mobile-task-pull-refresh')
  await indicator.waitFor({ state: 'attached' })
  await scroll.evaluate((node) => {
    document.activeElement?.blur()
    node.scrollTop = 0
  })
  const node = await scroll.elementHandle()
  await page.waitForFunction(
    (root) =>
      root.querySelector('[data-testid="mobile-task-pull-refresh"]')?.dataset
        .state === 'idle' &&
      root.scrollTop === 0 &&
      root.closest('[data-refreshing]')?.getAttribute('data-refreshing') !==
        'true' &&
      !Array.from(root.querySelectorAll('[aria-busy="true"]')).some(
        (region) => region.getClientRects().length > 0
      ),
    node
  )
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const bounds = await scroll.boundingBox()
  const x = Math.round(bounds.x + bounds.width / 2)
  const y = Math.round(Math.min(bounds.y + 300, bounds.y + bounds.height - 180))
  assert(
    await scroll.evaluate(
      (node, point) =>
        node.contains(document.elementFromPoint(point.x, point.y)),
      { x, y }
    ),
    '下拉起点必须落在当前列表内'
  )
  const client = await createMobileTouchSession(page)
  try {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1 }],
    })
    for (const delta of [20, 45, 80, 120, 150]) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y + delta, id: 1 }],
      })
    }
    await page.waitForFunction(
      (root) =>
        root.querySelector('[data-testid="mobile-task-pull-refresh"]')?.dataset
          .state === 'ready',
      node
    )
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
  } finally {
    await client.detach()
  }
}
