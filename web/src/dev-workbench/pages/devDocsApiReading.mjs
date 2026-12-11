import { extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'

export const DEV_DOCS_API_PATH = 'server/docs/api.md'
export const DEV_DOCS_API_FIELDS_ID = '全量接口字段合同--rpc-field-contracts'

export function buildDevDocsApiReading(source) {
  const headings = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6], { includeSourceLine: true })
  const fields = headings.find((heading) => heading.id === DEV_DOCS_API_FIELDS_ID)
  if (!fields) return null

  const firstChapter = headings.find((heading) => heading.level === 2)
  const sections = [{ startLine: 0, heading: headings[0], headings: [] }]
  const methods = []
  const domains = new Map()
  const byAnchor = new Map()
  let inDomainIndex = false
  let inFieldContracts = false

  for (const heading of headings) {
    if (heading.level === 2) {
      inDomainIndex = heading.id === '当前默认保留的业务域'
      inFieldContracts = heading === fields
    }
    const method = inFieldContracts && heading.level === 4
    if (inDomainIndex && heading.level === 3) {
      domains.set(heading.title.split(' ').at(-1), heading)
    }
    if (method || (inDomainIndex && heading.level === 3) || (heading.level === 2 && heading !== firstChapter)) {
      const domain = method ? heading.title.split(' ').at(-1).split('.')[0] : undefined
      sections.push({ startLine: heading.sourceLine, heading, headings: [], method, domain: domains.get(domain) })
    }
    if (method) methods.push({ value: heading.id, label: heading.title })
    const section = sections.at(-1)
    section.headings.push(heading)
    for (const name of [heading.id, ...heading.aliases]) byAnchor.set(name, section)
  }

  const lines = source.split('\n')
  sections.forEach((section, index) => {
    section.source = lines.slice(section.startLine, sections[index + 1]?.startLine).join('\n')
    section.previous = sections[index - 1]?.heading
    section.next = sections[index + 1]?.heading
  })
  return { headings, overview: sections[0], methods, byAnchor }
}
