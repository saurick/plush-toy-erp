import { mergedDocumentTargets } from '../../../../scripts/docs/workbench-documents.mjs'

const DEV_DOCS_ORIGIN = 'https://dev-docs.local'

export function buildDevDocsChapterOutline(headings, titleHeadingId, { deepChapterId, deepSectionLevel } = {}) {
  const bodyHeadings = headings.filter((heading) => heading.id !== titleHeadingId)
  const chapterLevel = Math.min(...bodyHeadings.map((heading) => heading.level))
  const chapters = []
  const locationByHeadingId = new Map()
  let chapter
  let tocHeadingId

  for (const heading of bodyHeadings) {
    if (heading.level === chapterLevel) {
      chapter = { heading, sections: [] }
      chapters.push(chapter)
      tocHeadingId = heading.id
    } else if (chapter && heading.level === (chapter.heading.id === deepChapterId ? deepSectionLevel : chapterLevel + 1)) {
      chapter.sections.push(heading)
      tocHeadingId = heading.id
    }
    if (chapter) {
      const location = {
        chapterId: chapter.heading.id,
        tocHeadingId,
      }
      locationByHeadingId.set(heading.id, location)
      heading.aliases?.forEach((alias) => locationByHeadingId.set(alias, location))
    }
  }
  return { chapters, locationByHeadingId }
}

export function resolveDevDocsReadingHeading(
  headings = [],
  { scrollTop = 0, clientHeight = 0, scrollHeight = 0, readingInset = 16 } = {},
  preferredHeadingId = ''
) {
  if (headings.length === 0) return ''
  const preferred = preferredHeadingId && headings.find((heading) => heading.id === preferredHeadingId)
  if (preferred && preferred.top >= scrollTop - 1 && preferred.top < scrollTop + clientHeight) {
    return preferred.id
  }
  if (
    scrollTop > 0 &&
    scrollHeight > clientHeight &&
    scrollTop + clientHeight >= scrollHeight - 1
  ) {
    return headings.at(-1).id
  }
  let current = headings[0].id
  for (const heading of headings) {
    if (heading.top > scrollTop + readingInset) break
    current = heading.id
  }
  return current
}

function decodeUrlPart(value = '') {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function normalizeHref(value = '') {
  const href = String(value || '').trim()
  if (href.startsWith('<') && href.endsWith('>')) {
    return href.slice(1, -1).trim()
  }
  return href
}

export function buildDevDocsLocation({
  pathname = '/__dev/docs',
  search = '',
  path = '',
  headingId = '',
} = {}) {
  const params = new URLSearchParams(search)
  params.set('path', String(path || '').trim())
  return {
    pathname,
    search: `?${params.toString()}`,
    hash: headingId ? `#${encodeURIComponent(headingId)}` : '',
  }
}

export function findDevDocsMarkdownAnchor(container, headingId = '') {
  const normalizedHeadingId = String(headingId || '').trim()
  if (!container || !normalizedHeadingId) return null

  return (
    [...container.querySelectorAll('[data-markdown-anchor]')].find(
      (element) => element.id === normalizedHeadingId
    ) || null
  )
}

function resolveRelativeDocHref(href, currentPath) {
  const normalizedHref = normalizeHref(href)
  const normalizedCurrentPath = String(currentPath || '').trim()
  if (!normalizedHref || !normalizedCurrentPath) {
    return null
  }

  if (normalizedHref.startsWith('#')) {
    return {
      path: normalizedCurrentPath,
      headingId: decodeUrlPart(normalizedHref.slice(1)),
    }
  }

  if (
    normalizedHref.startsWith('/') ||
    normalizedHref.startsWith('//') ||
    /^[a-z][a-z\d+.-]*:/iu.test(normalizedHref)
  ) {
    return null
  }

  let target
  try {
    target = new URL(
      normalizedHref,
      `${DEV_DOCS_ORIGIN}/${normalizedCurrentPath}`
    )
  } catch {
    return null
  }

  return {
    path: decodeUrlPart(target.pathname.replace(/^\/+/, '')),
    headingId: decodeUrlPart(target.hash.replace(/^#/, '')),
  }
}

export function resolveDevDocsMarkdownHref(href = '', currentPath = '') {
  const target = resolveRelativeDocHref(href, currentPath)
  return target && /\.md$/iu.test(target.path) ? target : null
}

const WORKBENCH_IMPLEMENTATION_FILE = /\.(?:[cm]?[jt]sx?|go|css|scss|less|sql|py|sh|bash|zsh|c|h|cpp|hpp|rb|rs|java|kt|swift|vue|svelte|ya?ml|toml|jsonc)$/iu

export function isWorkbenchImplementationLink(href = '') {
  let url
  try {
    url = new URL(href, DEV_DOCS_ORIGIN)
  } catch {
    return false
  }
  const path = decodeUrlPart(url.pathname)
  const requestedPath = url.searchParams.get('path') || path
  return ['file:', 'vscode:', 'zed:'].includes(url.protocol)
    || WORKBENCH_IMPLEMENTATION_FILE.test(requestedPath)
    || /(?:^|\/)(?:Makefile|Dockerfile(?:\.[^/]+)?|\.githooks\/[^/]+)$/iu.test(requestedPath)
    || url.hostname === 'raw.githubusercontent.com'
    || /\/-\/(?:blob|raw|tree|compare)\/|\/-\/commit\/[^/]+\/?$/u.test(path)
    || (url.hostname === 'github.com' && /\/(?:blob|raw|tree|compare)\/|\/commit\/[^/]+\/?$/u.test(path))
}

export function resolveDevDocsReaderHref(href, currentPath) {
  const target = resolveDevDocsMarkdownHref(href, currentPath)
  if (!target) return href
  const location = buildDevDocsLocation(target)
  return `${location.pathname}${location.search}${location.hash}`
}

export function getMergedDocumentFallback(path = '') {
  if (!Object.hasOwn(mergedDocumentTargets, path)) return null
  const [destination, headingId = ''] = mergedDocumentTargets[path].split('#')
  return { path: destination, headingId }
}

export function resolveDevDocsBookmark(documents, path, headingId = '') {
  const document = documents.find((item) => item.path === path)
  if ((!document || document.bookmarks) && Object.hasOwn(mergedDocumentTargets, path)) {
    const [destination, section = ''] = mergedDocumentTargets[path].split('#')
    if (section === '精确合同索引--canonical-contract-index' &&
        ['收付款核销与红冲', '采购应付从草稿到结清--purchase-payable-example', '采购应付从草稿到结清--purchase-payable-lifecycle'].includes(headingId)) {
      const finance = 'docs/business/finance/财务业务与核销.md'
      return documents.some((item) => item.path === finance && !item.bookmarks) ? { path: finance, headingId } : null
    }
    if (!documents.some((item) => item.path === destination && !item.bookmarks)) return null
    // 设计依据与设计说明原有同名章节，合并后使用独立的定位标识。
    if (section === 'design-rationale' && headingId === 'composite-cell-layout') headingId = 'composite-cell-rationale'
    if (section === 'design-rationale' && headingId === '全端任务与成品入库--task-fulfillment') headingId = 'task-fulfillment-rationale'
    return { path: destination, headingId: headingId || section }
  }
  if (!document?.bookmarks || !Object.hasOwn(document.bookmarks, headingId)) return null
  const target = resolveDevDocsMarkdownHref(document.bookmarks[headingId], path)
  return target && documents.some((item) => item.path === target.path && !item.bookmarks) ? target : null
}

// Keep IDs from the full document, including repeated headings and explicit aliases.
export function focusDevDocsSection(source, headings, anchor, focus = 'section') {
  if (focus === 'full') return null
  const automatic = focus !== 'section'
  if (automatic && (source.length < 12000 || headings.filter((heading) => heading.level === 2).length < 2)) return null
  if (automatic && !anchor && headings[0]?.level === 1) {
    // Retain the document introduction. If it only has a title, include the first chapter.
    const lines = source.split('\n')
    const chapters = headings.filter(({ level }) => level === 2)
    const intro = lines.slice(1, chapters[0].sourceLine).join('\n')
    const end = intro.includes('<!-- dev-docs:overview -->') ? chapters[0] : chapters[1]
    return { source: lines.slice(0, end.sourceLine).join('\n'), headings: headings.slice(0, headings.indexOf(end)) }
  }
  const index = headings.findIndex(({ id, aliases }) => id === anchor || aliases.includes(anchor))
  if (index < 0 || headings[index].level === 1) return null
  const start = headings[index]
  const lines = source.split('\n')
  const stop = headings.findIndex((heading, i) => i > index && heading.level <= start.level)
  const members = headings.slice(index, stop < 0 ? undefined : stop)
  const body = lines.slice(start.sourceLine, headings[stop]?.sourceLine).join('\n')
  const children = members.filter(({ level }) => level === start.level + 1)
  // Split only on real heading boundaries, never inside instructions, a table or a diagram.
  if (body.length > 1200 && children.length >= 4) {
    const next = lines.slice(start.sourceLine, children[1].sourceLine).join('\n').length > 600
      ? children[1] : children[2]
    return {
      headings: members.slice(0, members.indexOf(next)),
      source: lines.slice(start.sourceLine, next.sourceLine).join('\n'),
      next,
    }
  }
  return { source: body, headings: members, next: start.level > 2 ? headings[stop] : undefined }
}
