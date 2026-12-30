import React, { Children, Fragment, isValidElement } from 'react'
import {
  AppstoreOutlined,
  BranchesOutlined,
  CompassOutlined,
  FileTextOutlined,
  TableOutlined,
} from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { getDevDocsDisplayTitle } from '../config/devDocs.mjs'

function extractText(nodes) {
  return Children.toArray(nodes)
    .map((node) => (isValidElement(node) ? extractText(node.props?.children) : String(node ?? '')))
    .join('')
}

function summarizeLead(text, limit = 120) {
  const clean = String(text || '').replace(/\s+/gu, ' ').trim()
  if (!clean) return ''
  const sentence = clean.match(/^.{1,120}?[。！？]/u)?.[0]
  if (sentence && sentence.length <= limit) return sentence
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean
}

function unwrapHeading(node) {
  if (!isValidElement(node)) return null
  const candidate = node.type === Fragment ? Children.toArray(node.props.children)[0] : node
  if (candidate?.props?.['data-markdown-anchor'] === 'heading') {
    const levelMatch = /^h([1-6])$/u.exec(String(candidate.type || ''))
    return {
      node,
      element: candidate,
      id: candidate.props.id || '',
      level: levelMatch ? Number(levelMatch[1]) : 2,
      title: getDevDocsDisplayTitle(extractText(candidate.props.children)),
    }
  }
  return null
}

export function classifyVisualBlock(node) {
  if (!isValidElement(node)) return null
  const { type, props = {} } = node
  if (props.params && /^(mermaid|erp-diagram)(?:\s|$)/iu.test(String(props.params).trim())) {
    return 'diagram'
  }
  if (['mermaid', 'erp-diagram'].includes(props['data-docs-overview']) || ['mermaid', 'erp-diagram'].includes(props.docOverview)) {
    return 'diagram'
  }
  if (type === 'table') return 'table'
  if (props['data-guide'] || type?.devDocsGuideKind) return 'guide'
  if (props.cardList || String(props.className || '').includes('erp-markdown-card-grid')) return 'cards'
  if (props['data-docs-overview']) return 'guide'
  return null
}

// 仅保留文首或图后的纯链接导航短行（如 "[A](...) · [B](...)"），剥离冗长散文。
function isCompactLinkStrip(node) {
  if (!isValidElement(node) || node.type !== 'p') return false
  const parts = Children.toArray(node.props.children)
  if (!parts.length) return false
  let hasLink = false
  for (const part of parts) {
    if (isValidElement(part) && part.type === 'a') {
      hasLink = true
      continue
    }
    if (typeof part === 'string' && /^[\s·|/、，。；：\-—]+$/u.test(part)) continue
    return false
  }
  return hasLink
}

const ASSET_KIND_META = Object.freeze({
  diagram: { label: '图解', Icon: BranchesOutlined },
  table: { label: '表格', Icon: TableOutlined },
  guide: { label: '指引', Icon: CompassOutlined },
  cards: { label: '卡片', Icon: AppstoreOutlined },
})

function formatAssetBadges(kinds) {
  const counts = new Map()
  for (const kind of kinds) counts.set(kind, (counts.get(kind) || 0) + 1)
  return [...counts.entries()].map(([kind, count]) => ({
    kind,
    count,
    ...(ASSET_KIND_META[kind] || ASSET_KIND_META.guide),
  }))
}

export function insertContractBanner(nodes, contractBanner) {
  if (!contractBanner) return nodes
  const list = [...nodes]
  const firstHeadingIndex = list.findIndex((node) => unwrapHeading(node)?.level === 1)
  list.splice(
    firstHeadingIndex >= 0 ? firstHeadingIndex + 1 : 0,
    0,
    <Fragment key="dev-docs-contract-banner">{contractBanner}</Fragment>
  )
  return list
}

export function renderDevDocsAtlas(nodes, {
  buildSourceLocation,
  onRememberReading,
  onJumpAtlas,
  contractBanner,
  linkState,
} = {}) {
  let titleNode = null
  let leadNode = null
  const introBlocks = []
  const sections = []
  let currentSection = null

  for (const node of nodes) {
    const heading = unwrapHeading(node)
    if (heading && heading.level === 1 && !titleNode) {
      titleNode = node
      continue
    }

    if (heading) {
      if (heading.level === 2 || !currentSection) {
        currentSection = {
          id: heading.id,
          title: heading.title,
          headingNode: node,
          visualBlocks: [],
          visualKinds: [],
          linkStrips: [],
          proseExcerpt: '',
          subheadings: [],
        }
        sections.push(currentSection)
      } else {
        currentSection.subheadings.push({ id: heading.id, title: heading.title, node })
      }
      continue
    }

    const kind = classifyVisualBlock(node)
    if (!currentSection) {
      if (kind) {
        introBlocks.push({ node, kind })
      } else if (isCompactLinkStrip(node)) {
        introBlocks.push({ node, kind: 'links' })
      } else if (!leadNode && isValidElement(node) && node.type === 'p') {
        const text = extractText(node.props.children).trim()
        if (text) leadNode = node
      }
      continue
    }

    if (kind) {
      // 若此前有紧邻的子标题尚未挂载，先附带其子标题以保留图表上下文与锚点。
      const pendingSub = currentSection.subheadings.at(-1)
      if (pendingSub && !pendingSub.attached) {
        pendingSub.attached = true
        currentSection.visualBlocks.push(pendingSub.node)
      }
      currentSection.visualBlocks.push(node)
      currentSection.visualKinds.push(kind)
    } else if (isCompactLinkStrip(node)) {
      currentSection.linkStrips.push(node)
    } else if (!currentSection.proseExcerpt && isValidElement(node) && (node.type === 'p' || node.type === 'ul' || node.type === 'ol')) {
      currentSection.proseExcerpt = summarizeLead(extractText(node.props.children), 72)
    }
  }

  const visualSections = sections.filter((section) => section.visualBlocks.length > 0)
  const proseSections = sections.filter((section) => section.visualBlocks.length === 0)
  const hasIntroVisuals = introBlocks.some(({ kind }) => kind !== 'links')
  const showJumpBar = visualSections.length >= 2 || (hasIntroVisuals && visualSections.length >= 1) || proseSections.length > 0

  const output = []

  if (titleNode) output.push(titleNode)
  if (contractBanner) {
    output.push(<Fragment key="dev-docs-contract-banner">{contractBanner}</Fragment>)
  }

  if (leadNode) {
    output.push(React.cloneElement(leadNode, { key: 'dev-docs-atlas-lead', className: 'erp-dev-atlas__lead' }))
  }

  if (showJumpBar) {
    output.push(
      <nav key="dev-docs-atlas-jump" className="erp-dev-atlas__jump" aria-label="图谱章节定位">
        <span className="erp-dev-atlas__jump-label">图谱导航</span>
        <div className="erp-dev-atlas__jump-list">
          {visualSections.map((section) => (
            <button
              key={section.id || section.title}
              type="button"
              className="erp-dev-atlas__jump-pill"
              onClick={() => onJumpAtlas?.(section.id)}
            >
              <span>{section.title}</span>
              <span className="erp-dev-atlas__jump-count">{section.visualKinds.length}</span>
            </button>
          ))}
          {proseSections.length > 0 ? (
            <button
              type="button"
              className="erp-dev-atlas__jump-pill erp-dev-atlas__jump-pill--prose"
              onClick={() => {
                const strip = document.querySelector('.erp-dev-atlas__prose-strip')
                strip?.scrollIntoView({ block: 'start', behavior: 'smooth' })
              }}
            >
              <FileTextOutlined aria-hidden="true" />
              <span>纯文本章节 {proseSections.length}</span>
            </button>
          ) : null}
        </div>
      </nav>
    )
  }

  if (introBlocks.length > 0) {
    output.push(
      <section key="dev-docs-atlas-intro" className="erp-dev-atlas__intro" aria-label="首屏可视化概览">
        {introBlocks.map((entry, index) => (
          <Fragment key={`intro-${index}`}>{entry.node}</Fragment>
        ))}
      </section>
    )
  }

  if (visualSections.length > 0) {
    output.push(
      <div key="dev-docs-atlas-sections" className="erp-dev-atlas__sections">
        {visualSections.map((section) => {
          const badges = formatAssetBadges(section.visualKinds)
          return (
            <section
              key={section.id || section.title}
              className="erp-dev-atlas__section"
              data-atlas-section={section.id || undefined}
            >
              <div className="erp-dev-atlas__section-head">
                <div className="erp-dev-atlas__section-title">
                  {section.headingNode}
                  <div className="erp-dev-atlas__badges" aria-label="本节结构资产">
                    {badges.map(({ kind, count, label, Icon }) => (
                      <span key={kind} className="erp-dev-atlas__badge" data-asset-kind={kind}>
                        <Icon aria-hidden="true" />
                        <span>{count} {label}</span>
                      </span>
                    ))}
                  </div>
                </div>
                {buildSourceLocation ? (
                  <Link
                    className="erp-dev-atlas__source-btn"
                    to={buildSourceLocation(section.id)}
                    state={linkState}
                    onClick={onRememberReading}
                  >
                    <FileTextOutlined aria-hidden="true" />
                    <span>查看原文</span>
                  </Link>
                ) : null}
              </div>
              <div className="erp-dev-atlas__section-body">
                {section.visualBlocks.map((block, index) => (
                  <Fragment key={`${section.id}-asset-${index}`}>{block}</Fragment>
                ))}
                {section.linkStrips.length > 0 ? (
                  <div className="erp-dev-atlas__section-links">
                    {section.linkStrips.map((strip, index) => (
                      <Fragment key={`${section.id}-link-${index}`}>{strip}</Fragment>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>
          )
        })}
      </div>
    )
  }

  if (proseSections.length > 0) {
    output.push(
      <section key="dev-docs-atlas-prose" className="erp-dev-atlas__prose-strip" aria-label="纯文本章节溯源">
        <div className="erp-dev-atlas__prose-head">
          <div className="erp-dev-atlas__prose-title">
            <FileTextOutlined aria-hidden="true" />
            <strong>纯文本章节溯源</strong>
            <span className="erp-dev-atlas__prose-count">{proseSections.length} 节已收拢，按需跳原文查细则</span>
          </div>
          {buildSourceLocation ? (
            <Link
              className="erp-dev-atlas__source-btn"
              to={buildSourceLocation('')}
              state={linkState}
              onClick={onRememberReading}
            >
              <span>阅读全文底稿</span>
            </Link>
          ) : null}
        </div>
        <div className="erp-dev-atlas__prose-grid">
          {proseSections.map((section) => (buildSourceLocation ? (
            <Link
              key={section.id || section.title}
              className="erp-dev-atlas__prose-item"
              to={buildSourceLocation(section.id)}
              state={linkState}
              onClick={onRememberReading}
            >
              <span className="erp-dev-atlas__prose-item-head">
                <span className="erp-dev-atlas__prose-item-title">{section.title}</span>
                <span className="erp-dev-atlas__prose-item-action">原文 →</span>
              </span>
              {section.proseExcerpt ? (
                <span className="erp-dev-atlas__prose-item-excerpt">{section.proseExcerpt}</span>
              ) : null}
            </Link>
          ) : null))}
        </div>
      </section>
    )
  }

  return output
}
