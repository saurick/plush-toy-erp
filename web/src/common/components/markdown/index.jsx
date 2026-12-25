import React from 'react'
import { Remarkable } from 'remarkable'
import RemarkableReactRenderer from 'remarkable-react'
import { DiagramViewer } from '../diagram/DiagramViewer.jsx'
import {
  extractMarkdownHeadings,
  MARKDOWN_GUIDE_MARKER,
  MARKDOWN_OVERVIEW_MARKER,
  readMarkdownAnchorPrefix,
  stripMarkdownReaderDirectives,
} from './anchors.mjs'

export { extractMarkdownHeadings }

const CARD_LIST_MARKER = '<!-- dev-docs:cards -->'

function markReaderBlocks({ tokens }, { cardLists, documentOverviews, renderGuide }) {
  for (let index = tokens.length - 4; index >= 0; index -= 1) {
    const open = tokens[index]
    const text = tokens[index + 1]
    const close = tokens[index + 2]
    const next = tokens[index + 3]
    if (open.type !== 'paragraph_open' || open.level !== 0 ||
        text.type !== 'inline' || close.type !== 'paragraph_close' || next.level !== 0) continue

    const guide = renderGuide && MARKDOWN_GUIDE_MARKER.exec(text.content)?.[1]
    if (guide && next.type === (guide === 'steps' ? 'ordered_list_open' : 'bullet_list_open')) {
      next.readerGuide = guide
      tokens.splice(index, 3)
    } else if (cardLists && text.content === CARD_LIST_MARKER && next.type === 'bullet_list_open') {
      next.cardList = true
      tokens.splice(index, 3)
    } else if (documentOverviews && text.content === MARKDOWN_OVERVIEW_MARKER) {
      if (next.type === 'table_open') next.docOverview = 'table'
      if (next.type === 'ordered_list_open') {
        next.docOverview = 'steps'
        if (renderGuide) next.readerGuide = 'steps'
      }
      if (next.type === 'bullet_list_open' && next.cardList) next.docOverview = 'cards'
      const language = next.type === 'fence' ? fenceLanguage(next.params) : ''
      if (['mermaid', 'erp-diagram'].includes(language)) next.docOverview = language
      tokens.splice(index, 3)
    }
  }
}

function MarkdownList({ cardList, docOverview, children }) {
  if (!cardList) return <ul>{children}</ul>
  return <ul className="erp-markdown-card-grid" data-docs-overview={docOverview}>{children}</ul>
}

function markTableAnchors({ tokens }) {
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const cell = tokens[index]
    if (cell.type !== 'td_open' || tokens[index - 1]?.type !== 'tr_open') continue
    const inline = tokens[index + 1]
    const firstText = inline.children?.[0]
    if (inline.type !== 'inline' || firstText?.type !== 'text') continue
    const anchor = readMarkdownAnchorPrefix(firstText.content)
    if (!anchor) continue
    firstText.content = firstText.content.slice(anchor.length).trimStart()
    cell.readerAnchorId = anchor.id
    cell.readerAnchorType = 'table'
  }
}

function fenceLanguage(params) {
  return String(params || '')
    .trim()
    .split(/\s+/)[0]
    .toLowerCase()
}

function MarkdownPre({ type, params, content, children, renderFence, sectionTitle, docOverview }) {
  const language = type === 'fence' ? fenceLanguage(params) : ''
  const title = language === 'mermaid'
    ? content.match(/^[ \t]*accTitle:[ \t]*(.+)$/mu)?.[1].trim() || sectionTitle
    : sectionTitle
  const custom = renderFence?.(language, content, title)
  if (custom === null) return null
  const rendered = custom ?? (language === 'mermaid' ? <DiagramViewer chart={content} label={title} /> : undefined)
  if (!rendered) return <pre>{children}</pre>
  return docOverview ? <div data-docs-overview={docOverview}>{rendered}</div> : rendered
}

const renderMarkdownNode = (node, headingQueue, options) => {
  if (!React.isValidElement(node)) {
    return node
  }

  const { renderHeading, resolveLinkHref, renderLink, renderFence } = options
  const elementType = String(node.type || '')
  const headingMatch = /^h([1-6])$/.exec(elementType)
  const nextHeading = headingMatch ? headingQueue.shift() : null
  if (nextHeading) options.sectionTitle = nextHeading.title
  const children = React.Children.map(node.props.children, (child) =>
    renderMarkdownNode(child, headingQueue, options)
  )
  if (renderLink && children?.length === 0 && (['ul', 'ol', 'li'].includes(elementType) || node.type === MarkdownList)) return null

  if (!nextHeading) {
    const guide = node.props['data-reader-guide']
    if (guide && options.renderGuide) {
      const result = options.renderGuide(guide, children, node.props['data-docs-overview'])
      if (result) return result
    }
    if (node.type === MarkdownPre && renderFence) {
      return React.cloneElement(node, { renderFence, sectionTitle: options.sectionTitle }, children)
    }
    if (elementType === 'a') {
      const link = React.cloneElement(node, { href: resolveLinkHref ? resolveLinkHref(node.props.href) : node.props.href }, children)
      return renderLink ? renderLink(link) : link
    }
    return React.cloneElement(node, undefined, children)
  }

  const aliasAnchors = nextHeading.aliases.map((alias) => (
    <span
      key={`markdown-anchor-${alias}`}
      id={alias}
      data-markdown-anchor="alias"
      aria-hidden="true"
    />
  ))

  const heading = React.cloneElement(node, {
    id: nextHeading.id,
    'data-markdown-anchor': 'heading',
    children: [...aliasAnchors, ...React.Children.toArray(children)],
  })
  return renderHeading ? renderHeading(heading, nextHeading) : heading
}

// Markdown md展示
export const Markdown = ({ source, headings, renderHeading, resolveLinkHref, renderLink, renderFence, renderGuide, renderBlocks, cardLists = false, documentOverviews = false, hideSkillManifest = false }) => {
  const md = new Remarkable()
  md.core.ruler.after('inline', 'table_anchors', markTableAnchors)
  if (renderFence) {
    md.core.ruler.after('inline', 'reader_code_blocks', ({ tokens }) => {
      for (const token of tokens) {
        if (token.type === 'code') token.type = 'fence'
      }
    })
  }
  if (cardLists || documentOverviews || renderGuide) {
    md.core.ruler.after('inline', 'reader_blocks', (state) => markReaderBlocks(state, { cardLists, documentOverviews, renderGuide }))
  }
  const ReactRenderer =
    RemarkableReactRenderer.default || RemarkableReactRenderer
  md.renderer = new ReactRenderer({
    remarkableProps: {
      docOverview: (value, type) => ['table', 'ol'].includes(type) ? { key: 'data-docs-overview', value } : undefined,
      readerAnchorId: 'id',
      readerAnchorType: 'data-markdown-anchor',
      readerGuide: 'data-reader-guide',
    },
    components: {
      pre: MarkdownPre,
      ...(cardLists ? { ul: MarkdownList } : {}),
    },
  })
  const headingQueue = [...(headings ?? extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6]))]
  const renderSource = stripMarkdownReaderDirectives(source, { keepOverview: documentOverviews, keepGuides: Boolean(renderGuide), hideSkillManifest })
  const renderOptions = { renderHeading, resolveLinkHref, renderLink, renderFence, renderGuide }
  const rendered = React.Children.map(md.render(renderSource), (node) =>
    renderMarkdownNode(node, headingQueue, renderOptions)
  ) || []
  const nodes = renderBlocks ? renderBlocks(rendered) : rendered
  // React refresh traverses sibling fibers recursively. Bound each group so
  // long references remain refreshable without changing DOM or anchor order.
  const groups = []
  for (let index = 0; index < nodes.length; index += 128) {
    groups.push(
      <React.Fragment key={`markdown-group-${index}`}>
        {nodes.slice(index, index + 128)}
      </React.Fragment>
    )
  }
  return groups
}
