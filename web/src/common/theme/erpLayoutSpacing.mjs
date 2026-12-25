// 桌面基准按 CSS 像素定义。窄屏的页面与触控尺寸仍由响应式样式选择。
export const layoutSpacing = Object.freeze({
  page: 8,
  gap: 6,
  panelBlock: 6,
  panelInline: 12,
  commandBlock: 5,
  commandInline: 7,
  tableHeaderBlock: 10,
  smallCellInline: 11,
  matrixCellInline: 6,
  pagerBlock: 8,
  pagerInline: 10,
  control: 34,
  standardRow: 52,
  compactRow: 42,
})

export function tableCellBlock(density) {
  const row = density === 'compact' ? layoutSpacing.compactRow : layoutSpacing.standardRow
  return (row - layoutSpacing.control) / 2
}

// 让样式、主题和设计图解共用数值，首次布局测量前就能解析变量。
export const layoutVariables = Object.freeze(Object.fromEntries(
  Object.entries({
    ...layoutSpacing,
    standardCellBlock: tableCellBlock('standard'),
    compactCellBlock: tableCellBlock('compact'),
  }).map(([key, value]) => [
    `--erp-layout-${key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`,
    `${value}px`,
  ])
))
