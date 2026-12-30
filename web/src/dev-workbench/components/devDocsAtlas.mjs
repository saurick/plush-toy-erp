// 纯函数：识别文档可视化结构资产并判定阅读模式。

const DIAGRAM_FENCE_RE = /^```[ \t]*(?:mermaid|erp-diagram)(?:\s|$)/imu
const FENCE_BOUNDARY_RE = /^[ \t]*(`{3,}|~{3,})([^\n]*)$/u
const TABLE_SEPARATOR_RE = /^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*:?-{3,}:?[ \t]*\|?[ \t]*$/u
const GUIDE_MARKER_RE = /^<!--\s*dev-docs:(steps|paths|checks|questions)\s*-->$/u
const CARDS_MARKER_RE = /^<!--\s*dev-docs:cards\s*-->$/u
const OVERVIEW_MARKER_RE = /^<!--\s*dev-docs:overview\s*-->$/u

export const DEV_DOCS_VIEW_ATLAS = 'atlas'
export const DEV_DOCS_VIEW_SOURCE = 'source'

export function analyzeDevDocsVisualAssets(source = '') {
  const text = String(source || '')
  if (!text) {
    return {
      diagramCount: 0,
      tableCount: 0,
      guideCount: 0,
      cardListCount: 0,
      overviewCount: 0,
      hasVisualAssets: false,
    }
  }

  const lines = text.split(/\r?\n/u)
  let diagramCount = 0
  let tableCount = 0
  let guideCount = 0
  let cardListCount = 0
  let overviewCount = 0
  let activeFence = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()

    if (activeFence) {
      if (trimmed.startsWith(activeFence[0]) && trimmed.length >= activeFence.length && /^(`+|~+)$/u.test(trimmed)) {
        activeFence = null
      }
      continue
    }

    const fenceMatch = FENCE_BOUNDARY_RE.exec(line)
    if (fenceMatch) {
      [, activeFence] = fenceMatch
      if (DIAGRAM_FENCE_RE.test(trimmed)) diagramCount += 1
      continue
    }

    if (GUIDE_MARKER_RE.test(trimmed)) {
      guideCount += 1
      continue
    }
    if (CARDS_MARKER_RE.test(trimmed)) {
      cardListCount += 1
      continue
    }
    if (OVERVIEW_MARKER_RE.test(trimmed)) {
      overviewCount += 1
      continue
    }
    if (
      index > 0 &&
      TABLE_SEPARATOR_RE.test(line) &&
      lines[index - 1].includes('|')
    ) {
      tableCount += 1
    }
  }

  return {
    diagramCount,
    tableCount,
    guideCount,
    cardListCount,
    overviewCount,
    hasVisualAssets: diagramCount + tableCount + guideCount + cardListCount + overviewCount > 0,
  }
}

export function resolveDevDocsReadingMode({
  hasVisualAssets = false,
  requestedView = '',
  requestedFocus = '',
  requestedHeadingId = '',
  isApiDoc = false,
  docPath = '',
} = {}) {
  if (!hasVisualAssets || isApiDoc) {
    return { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: false }
  }
  if (requestedView === DEV_DOCS_VIEW_ATLAS || requestedView === DEV_DOCS_VIEW_SOURCE) {
    return { mode: requestedView, canSwitchMode: true }
  }
  // 显式指定阅读范围（本节/全文）、带具体章节锚点深链或按岗位连续阅读的操作手册，默认直达原文底稿（仍可一键切换可视化图谱）。
  if (
    requestedFocus === 'full' ||
    requestedFocus === 'section' ||
    Boolean(requestedHeadingId) ||
    String(docPath || '').startsWith('docs/manuals/')
  ) {
    return { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: true }
  }
  return { mode: DEV_DOCS_VIEW_ATLAS, canSwitchMode: true }
}
