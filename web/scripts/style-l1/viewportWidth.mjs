// 浏览器布局断言与控制台示例共用相同的像素容差。
export const horizontalTolerance = 2

export function withinViewport(contentWidth, viewportWidth) {
  return contentWidth <= viewportWidth + horizontalTolerance
}
