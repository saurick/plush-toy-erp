import React, { Children, isValidElement, useState } from 'react'
import { ArrowRightOutlined, BranchesOutlined, CheckSquareOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { Checkbox, Progress } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SearchInput from '@/common/components/SearchInput'

function readableText(nodes) {
  return Children.toArray(nodes).map((node) => (
    isValidElement(node) ? readableText(node.props.children) : String(node)
  )).join('')
}

// 只接管每行都有明确标题的单层清单，保留正文已解析的链接与行内样式。
function readRow(item) {
  if (item.type !== 'li') return null
  const parts = Children.toArray(item.props.children)
  const [title, ...body] = parts.length === 1 && parts[0].type === 'p'
    ? Children.toArray(parts[0].props.children) : parts
  if (title?.type !== 'strong' || Children.toArray(title.props.children).some(isValidElement) ||
    body.some((node) => isValidElement(node) &&
      !['a', 'em', 'strong', 'code', 's'].includes(node.type))) return null
  const name = readableText(title).trim()
  const description = readableText(body).trim()
  if (!name || !description) return null
  return { name, body, text: `${name} ${description}` }
}

function GuideChecks({ rows }) {
  const [checked, setChecked] = useState([])
  return (
    <div className="erp-doc-guide" data-guide="checks">
      <div className="erp-doc-guide__bar">
        <strong><CheckSquareOutlined /> 本次核对</strong>
        <Progress className="erp-doc-guide__progress" aria-label="本次阅读核对进度" percent={Math.round(100 * checked.length / rows.length)} showInfo={false} />
        <span role="status">{checked.length} / {rows.length}</span>
        <ToolbarButton size="small" disabled={!checked.length} onClick={() => setChecked([])}>重置</ToolbarButton>
      </div>
      {rows.map(({ name, body }, index) => (
        <div className="erp-doc-guide__row" key={index}>
          <Checkbox
            checked={checked.includes(index)}
            onChange={(event) => {
              const next = event.target.checked
              setChecked((current) => next ? [...current, index] : current.filter((id) => id !== index))
            }}
          >
            {name}
          </Checkbox>
          <ArrowRightOutlined aria-hidden="true" />
          <span>{body}</span>
        </div>
      ))}
    </div>
  )
}
GuideChecks.devDocsGuideKind = 'checks'

function GuideQuestions({ rows }) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = rows.map(({ text }) => text.toLowerCase().includes(term))
  return (
    <div className="erp-doc-guide" data-guide="questions">
      <div className="erp-doc-guide__bar">
        <strong><InfoCircleOutlined /> 常见问题</strong>
        <SearchInput
          aria-label="搜索本组问题和答案"
          placeholder="搜索问题或关键词"
          value={query}
          onFilter={setQuery}
          allowClear
        />
      </div>
      {rows.map((row, index) => (
        <section data-reading-group key={index} hidden={!matches[index]}>
          <h3>{row.name}</h3>
          <div>{row.body}</div>
        </section>
      ))}
      {!matches.some(Boolean) && <div role="status">本组没有匹配的问题。清空搜索可查看全部。</div>}
    </div>
  )
}
GuideQuestions.devDocsGuideKind = 'questions'

export { GuideChecks, GuideQuestions }

export function renderDevDocsGuide(kind, children, overview) {
  const rows = Children.toArray(children).map(readRow)
  if (rows.length < 2 || rows.some((row) => !row)) return null
  if (kind === 'steps') {
    return (
      <div className="erp-doc-guide" data-guide="steps" data-docs-overview={overview}>
        <ol>
          {rows.map(({ name, body }, index) => (
            <li key={index}>
              <span className="erp-doc-guide__number" aria-hidden="true">{index + 1}</span>
              <strong>{name}</strong>
              <span>{body}</span>
            </li>
          ))}
        </ol>
      </div>
    )
  }
  if (kind === 'paths') {
    return (
      <div className="erp-doc-guide" data-guide="paths">
        <BranchesOutlined className="erp-doc-guide__fork" aria-hidden="true" />
        <div>
          {rows.map(({ name, body }, index) => (
            <div className="erp-doc-guide__row" key={index}>
              <strong>{name}</strong>
              <ArrowRightOutlined aria-hidden="true" />
              <span>{body}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }
  // 滚动时保留本篇的临时状态，清单内容变化后重新核对。
  const identity = JSON.stringify(rows.map(({ text }) => text))
  if (kind === 'checks') return <GuideChecks key={identity} data-guide="checks" rows={rows} />
  if (kind === 'questions') return <GuideQuestions key={identity} data-guide="questions" rows={rows} />
  return null
}
