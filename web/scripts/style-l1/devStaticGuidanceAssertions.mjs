import assert from 'node:assert/strict'
import { expect } from 'playwright/test'

async function assertGuidanceGeometry(panel, label, longText = false) {
  const { text, divider, childrenFit, pageOverflow } = await panel.evaluate((section, useLongText) => {
    const heading = section.querySelector(':scope > h3')
    const body = section.querySelector(':scope > .erp-dev-static-guidance__content')
    // 发布依据还包含独立带边框的卡片，框内留白与共享正文的起点分别核对。
    const prose = body.querySelector(':scope > p')
    const runs = Object.entries({
      标题: heading.querySelector('span'),
      副标题: heading.querySelector('small'),
      正文: prose || body,
    }).flatMap(([name, element]) => {
      if (!element) return []
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      const nodes = []
      while (walker.nextNode()) {
        if (walker.currentNode.data.trim()) nodes.push(walker.currentNode)
      }
      return [{ name, element, nodes }]
    })
    const originals = useLongText
      ? runs.map(({ nodes: [node] }) => [node, node.data])
      : []
    try {
      for (const [node, value] of originals) {
        node.data = `${value} ${'WorkbenchGuidance'.repeat(24)}`
      }
      const panelBox = section.getBoundingClientRect()
      const panelStyle = getComputedStyle(section)
      const left = panelBox.left + parseFloat(panelStyle.borderLeftWidth)
      const right = panelBox.right - parseFloat(panelStyle.borderRightWidth)
      const range = document.createRange()
      const text = Object.fromEntries(runs.map(({ name, element, nodes }) => {
        const boxes = nodes.flatMap((node) => {
          range.selectNodeContents(node)
          return [...range.getClientRects()].filter((box) => box.width > 0)
        })
        const bounds = element.getBoundingClientRect()
        return [name, {
          firstInset: boxes.length ? boxes[0].left - left : Number.NaN,
          startInset: Math.min(...boxes.map((box) => box.left - left)),
          endInset: Math.min(...boxes.map((box) => right - box.right)),
          lines: new Set(boxes.map((box) => Math.round(box.top))).size,
          visible: boxes.length > 0 && getComputedStyle(element).visibility === 'visible' &&
            boxes.every((box) => box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1),
        }]
      }))
      const bodyBox = body.getBoundingClientRect()
      return {
        text,
        childrenFit: [...body.children].every((child) => {
          const rect = child.getBoundingClientRect()
          return rect.left >= bodyBox.left - 1 && rect.right <= bodyBox.right + 1
        }),
        pageOverflow: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - window.innerWidth,
        divider: {
          start: bodyBox.left - left,
          end: right - bodyBox.right,
          width: parseFloat(getComputedStyle(body).borderTopWidth),
        },
      }
    } finally {
      for (const [node, value] of originals) node.data = value
    }
  }, longText)

  assert(childrenFit, `${label}正文中的卡片和段落须完整位于内容区`)
  const expectedInset = 12
  const titleInset = text.标题.firstInset
  const bodyInset = text.正文.firstInset
  assert(
    Math.abs(titleInset - expectedInset) <= 0.5 && Math.abs(bodyInset - expectedInset) <= 0.5,
    `${label}从外框内侧到标题和正文应各为 12px，实测标题 ${titleInset}px、正文 ${bodyInset}px`
  )
  assert(
    Math.abs(divider.start) <= 0.5 && Math.abs(divider.end) <= 0.5 && divider.width === 1,
    `${label}正文分隔线应通栏`
  )
  assert(pageOverflow <= 2, `${label}页面横向溢出 ${pageOverflow}px`)
  for (const [name, layout] of Object.entries(text)) {
    assert(
      layout.visible && layout.startInset >= expectedInset - 0.5 && layout.endInset >= expectedInset - 0.5,
      `${label}${name}完整显示并保留两侧内边距`
    )
    if (longText) assert(layout.lines > 1, `${label}${name}应换行`)
  }
}

export async function verifyDevStaticGuidance(page, { title, hint, narrowWidth }) {
  const panel = page.locator('.erp-dev-static-guidance').filter({
    has: page.getByText(title, { exact: true }),
  })
  await expect(panel.locator(':scope > h3 > span')).toHaveText(title)
  const subtitle = panel.locator(':scope > h3 > small')
  if (hint) {
    await expect(subtitle).toHaveText(hint)
  } else {
    await expect(subtitle).toHaveCount(0)
  }

  const viewport = page.viewportSize()
  try {
    await assertGuidanceGeometry(panel, `${title}（${viewport.width}px）`)
    await page.setViewportSize({ ...viewport, width: narrowWidth })
    await assertGuidanceGeometry(panel, `${title}（${narrowWidth}px）`)
    await assertGuidanceGeometry(panel, `${title}（${narrowWidth}px，长文本）`, true)
  } finally {
    await page.setViewportSize(viewport)
  }
}
