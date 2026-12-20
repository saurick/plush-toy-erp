const SUPPORTED_ANCHOR_PREFIX =
  /^\s*<a\s+(?:id|name)=["']([\p{L}\p{N}][\p{L}\p{M}\p{N}._:-]*)["']\s*><\/a>/iu
const COLLAPSE_MARKER = '<!-- dev-docs:collapse -->'
const SKILL_MANIFEST = /^---\r?\nname:[ \t]+[a-z0-9-]+[ \t]*\r?\ndescription:[ \t]+[^\r\n]+\r?\n---(?:\r?\n|$)/u
const WORKBENCH_DOC_METADATA = /^(?:(?:Doc Type \/ 文档类型|Status \/ 状态|Runtime Source of Truth \/ 运行时真源|Schema Source of Truth \/ Schema 真源):[^\r\n]+\r?\n)+\r?\n/u
const DOCUMENT_COMMENT_LINE = /^ {0,3}<!--(?![ \t]*dev-docs:)(?:(?!-->)[^\r\n])*-->[ \t]*$/u
export const MARKDOWN_OVERVIEW_MARKER = '<!-- dev-docs:overview -->'
export const MARKDOWN_GUIDE_MARKER = /^<!-- dev-docs:(steps|paths|checks|questions) -->$/u

function readFenceStart(line = '') {
  const match = /^(`{3,}|~{3,})/u.exec(String(line).trim())
  if (!match) return null
  return {
    marker: match[1][0],
    length: match[1].length,
  }
}

function closesFence(line, fence) {
  if (!fence) return false
  const trimmed = String(line).trim()
  const markerPattern = fence.marker === '`' ? '`' : '~'
  return new RegExp(`^${markerPattern}{${fence.length},}\\s*$`, 'u').test(
    trimmed
  )
}

function explicitAnchorId(line = '') {
  const match = readMarkdownAnchorPrefix(line)
  return match && !line.slice(match.length).trim() ? match.id : ''
}

export function readMarkdownAnchorPrefix(text = '') {
  const match = SUPPORTED_ANCHOR_PREFIX.exec(text)
  return match ? { id: match[1], length: match[0].length } : null
}

function anchorsFollowingHeading(lines, anchorIndex) {
  for (let index = anchorIndex + 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim()
    if (!trimmed || explicitAnchorId(lines[index]) || lines[index].trimEnd() === COLLAPSE_MARKER || DOCUMENT_COMMENT_LINE.test(lines[index])) continue
    return /^(#{1,6})\s+(.+?)\s*$/u.test(trimmed)
  }
  return false
}

export function stripMarkdownHeading(rawTitle = '') {
  return String(rawTitle || '')
    .replace(/\s+#+\s*$/u, '')
    .replace(/`([^`]+)`/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\*([^*]+)\*/gu, '$1')
    .replace(/~~([^~]+)~~/gu, '$1')
    .replace(/<\/?[^>]+>/gu, '')
    .trim()
}

// Match GitHub's documented heading-link contract used by repository Markdown:
// spaces become hyphens, other whitespace and punctuation are removed, and
// Unicode letters/numbers remain available for headings such as Chinese text.
export function slugifyMarkdownHeading(rawTitle = '') {
  let slug = ''
  for (const character of stripMarkdownHeading(rawTitle).toLowerCase()) {
    if (character === ' ') {
      slug += '-'
      continue
    }
    if (/\s/u.test(character)) continue
    if (/^[\p{L}\p{M}\p{N}_-]$/u.test(character)) slug += character
  }
  return slug
}

export function stripMarkdownReaderDirectives(markdown = '', { keepOverview = false, keepGuides = false, hideSkillManifest = false } = {}) {
  let fence = null
  let source = String(markdown || '')
  if (hideSkillManifest) source = source.replace(SKILL_MANIFEST, '')
  if (keepOverview) source = source.replace(WORKBENCH_DOC_METADATA, '')
  const lines = source.split(/\r?\n/u)
  return lines
    .map((line, index) => {
      if (fence) {
        if (closesFence(line, fence)) fence = null
        return line
      }
      const nextFence = readFenceStart(line)
      if (nextFence) {
        fence = nextFence
        return line
      }
      if (line.trimEnd() === COLLAPSE_MARKER) return ''
      if (DOCUMENT_COMMENT_LINE.test(line)) return ''
      if (!keepOverview && line === MARKDOWN_OVERVIEW_MARKER) return ''
      if (!keepGuides && MARKDOWN_GUIDE_MARKER.test(line)) return ''
      return explicitAnchorId(line) && anchorsFollowingHeading(lines, index)
        ? ''
        : line
    })
    .join('\n')
}

export function extractMarkdownHeadings(source = '', levels = [2], { includeSourceLine = false } = {}) {
  const normalizedLevels = new Set(
    levels
      .map((level) => Number(level || 0))
      .filter((level) => Number.isInteger(level) && level > 0 && level <= 6)
  )
  const headingCounts = new Map()
  const headings = []
  let headingOrdinal = 0
  let fence = null
  let pendingAliases = []
  let firstAliasLine = null

  for (const [sourceLine, line] of String(source || '').split(/\r?\n/u).entries()) {
    if (fence) {
      if (closesFence(line, fence)) fence = null
      continue
    }

    const nextFence = readFenceStart(line)
    if (nextFence) {
      fence = nextFence
      pendingAliases = []
      firstAliasLine = null
      continue
    }

    if (line.trimEnd() === COLLAPSE_MARKER || DOCUMENT_COMMENT_LINE.test(line)) continue

    const anchorId = explicitAnchorId(line)
    if (anchorId) {
      if (!pendingAliases.includes(anchorId)) pendingAliases.push(anchorId)
      firstAliasLine ??= sourceLine
      continue
    }

    const trimmed = line.trim()
    const heading = /^(#{1,6})\s+(.+?)\s*$/u.exec(trimmed)
    if (!heading) {
      if (trimmed) {
        pendingAliases = []
        firstAliasLine = null
      }
      continue
    }

    headingOrdinal += 1
    const level = heading[1].length
    const title = stripMarkdownHeading(heading[2])
    if (!title) {
      pendingAliases = []
      firstAliasLine = null
      continue
    }

    const baseId = slugifyMarkdownHeading(title) || `section-${headingOrdinal}`
    const duplicateCount = headingCounts.get(baseId) || 0
    headingCounts.set(baseId, duplicateCount + 1)
    const id = duplicateCount > 0 ? `${baseId}-${duplicateCount}` : baseId
    const aliases = pendingAliases.filter((alias) => alias !== id)
    const blockStart = firstAliasLine ?? sourceLine
    pendingAliases = []
    firstAliasLine = null

    if (normalizedLevels.has(level)) {
      const section = { aliases, id, level, title }
      if (includeSourceLine) section.sourceLine = blockStart
      headings.push(section)
    }
  }

  return headings
}

export function extractMarkdownAnchorIds(markdown = '') {
  const ids = new Set()
  for (const heading of extractMarkdownHeadings(markdown, [1, 2, 3, 4, 5, 6])) {
    ids.add(heading.id)
    heading.aliases.forEach((alias) => ids.add(alias))
  }
  let fence = null
  let inTable = false
  const lines = String(markdown || '').split(/\r?\n/u)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (fence) {
      if (closesFence(line, fence)) fence = null
      continue
    }
    fence = readFenceStart(line)
    const row = /^ {0,3}\|(.+)/u.exec(line)
    if (!row) {
      inTable = false
      continue
    }
    if (inTable) {
      const anchor = readMarkdownAnchorPrefix(row[1])
      if (anchor) ids.add(anchor.id)
    } else if (/^ {0,3}\|(?:\s*:?-+:?\s*\|)+\s*$/u.test(lines[index + 1] || '')) {
      inTable = true
    }
  }
  return ids
}
