import React, { Children, Fragment, isValidElement, useState } from 'react'
import { BarsOutlined, BranchesOutlined, CompassOutlined, OrderedListOutlined, TableOutlined } from '@ant-design/icons'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import { getDevDocsDisplayTitle } from '../config/devDocs.mjs'
import '../styles/dev-docs-scan.css'

const formats = [
  ['diagram', '图解', BranchesOutlined],
  ['table', '表格', TableOutlined],
  ['steps', '编号清单', OrderedListOutlined],
  ['guide', '阅读指引', CompassOutlined],
  ['points', '章节速读', BarsOutlined],
]

function textOf(nodes) {
  return Children.toArray(nodes).map((node) => (
    isValidElement(node) ? textOf(node.props.children) : String(node)
  )).join('')
}

// 只断开普通文本里的完整句子。链接、强调、命令与引文保持原样。
function scanParagraph(node) {
  const text = textOf(node.props.children)
  if (text.length < 90 || /[“「《][^”」》]*[。；]/u.test(text)) return node
  const lines = [[]]
  for (const child of Children.toArray(node.props.children)) {
    if (typeof child !== 'string') {
      lines.at(-1).push(child)
      continue
    }
    for (const part of child.split(/(?<=[。；])/u)) {
      lines.at(-1).push(part)
      if (/[。；]$/u.test(part)) lines.push([])
    }
  }
  if (!textOf(lines.at(-1)).trim()) {
    const tail = lines.pop()
    lines.at(-1)?.push(...tail)
  }
  if (lines.length < 2) return node
  return React.cloneElement(node, { className: 'erp-dev-scan-points' }, lines.map((line, index) => <span key={index}>{line}</span>))
}

function blockFormat(node) {
  const { type, props } = node
  if (props.params && /^(mermaid|erp-diagram)(?:\s|$)/iu.test(props.params.trim())) return 'diagram'
  if (type === 'table') return 'table'
  if (type === 'ol' || props['data-guide'] === 'steps') return 'steps'
  if (props['data-guide'] || props.cardList || props.rows) return 'guide'
  if (type === 'p' || Children.toArray(props.children)[0]?.type === 'li') return 'points'
  return null
}

function sectionPreview({ props }) {
  const first = Children.toArray(props.children)[0]
  const item = first?.type === 'li' ? Children.toArray(first.props.children) : null
  const content = item?.[0]?.type === 'p' ? item[0] : item || props.children
  const excerpt = textOf(content).trim()
  return excerpt.match(/^.{1,80}?[。！？]/u)?.[0] || excerpt.replace(/^(.{80}).+$/su, '$1…')
}

function ScanIndex({ groups, onOpen, initialKind }) {
  const [active, setActive] = useState(initialKind)
  const selected = groups.get(active)
  return (
    <nav className="erp-dev-scan" aria-label="图文速览">
      <div className="erp-dev-scan__choices">
        <strong>图文速览</strong>
        {formats.map(([key, title, Icon]) => {
          const match = groups.get(key)
          return match && (
            <FilterChip
              key={key}
              count={key === 'points' ? match.sections.size : match.count}
              selected={active === key}
              onClick={() => setActive(active === key ? '' : key)}
            >
              <Icon aria-hidden="true" /> {title}
            </FilterChip>
          )
        })}
      </div>
      {selected && (
        <div className="erp-dev-scan__sections" data-kind={active}>
          {active === 'points' && <strong>原文节选 · 选择章节查看完整条件</strong>}
          {active === 'guide' && <strong>导航卡片、条件分支、核对清单与常见问题</strong>}
          {[...selected.sections.values()].map(({ id, title, count, preview }) => (
            <button key={id} type="button" onClick={() => onOpen(id)}>
              <span>{title}</span>
              {active === 'points' ? <span className="erp-dev-scan__excerpt">{preview}</span> : <b>{count}</b>}
            </button>
          ))}
        </div>
      )}
    </nav>
  )
}

// 只统计当前已解析的顶层正文。接口分节、代码示例和嵌套清单不会另算一份。
export function renderDevDocsScan(nodes, onOpen, initialKind = '') {
  const groups = new Map()
  let section = { id: '', title: '文首' }
  const blocks = nodes.map((node) => {
    if (!isValidElement(node)) return node
    const heading = node.type === Fragment ? Children.toArray(node.props.children)[0] : node
    if (heading?.props?.['data-markdown-anchor'] === 'heading') {
      section = { id: heading.props.id, title: getDevDocsDisplayTitle(textOf(heading.props.children)) }
      return node
    }
    const block = node.type === 'p' ? scanParagraph(node) : node
    const kind = blockFormat(block)
    if (kind) {
      if (!groups.has(kind)) groups.set(kind, { count: 0, sections: new Map() })
      const group = groups.get(kind)
      const entry = group.sections.get(section.id) || { ...section, count: 0 }
      if (!entry.preview && kind === 'points') entry.preview = sectionPreview(block)
      entry.count++
      group.count++
      group.sections.set(section.id, entry)
    }
    return block
  })
  if (groups.size && blocks.length > 1) {
    blocks.splice(blocks[0]?.type === 'h1' || blocks[0]?.type === Fragment ? 1 : 0, 0, <ScanIndex key="scan" groups={groups} onOpen={onOpen} initialKind={initialKind} />)
  }
  return blocks
}
