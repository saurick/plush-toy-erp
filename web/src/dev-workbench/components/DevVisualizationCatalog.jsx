import React, { useRef } from 'react'
import { CloseOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input } from 'antd'
import { Link } from 'react-router-dom'
import { filterVisualizationCatalog, resolveVisualizationExample } from '../config/devVisualization.mjs'
import { WorkbenchEmpty, WorkbenchSection } from './WorkbenchPattern.jsx'

const QUESTIONS = {
  flow: '下一步允许怎么走？',
  relations: '谁和谁有关？',
  progress: '这笔业务走到哪了？',
  planning: '哪天到期，安排会重叠吗？',
  steps: '先做哪步，再做哪步？',
  annotations: '这个位置该填什么？',
  interaction: '点了以后会发生什么？',
  charts: '差多少，趋势怎样？',
  tables: '哪里有差异或缺口？',
}

const THUMBNAILS = {
  flow: <><path d="M18 22H32M32 22V9H47M32 22V35H47" /><rect x="2" y="16" width="17" height="12" /><rect x="47" y="3" width="20" height="12" /><rect x="47" y="29" width="20" height="12" /></>,
  relations: <><path d="M35 13V22M12 30V22H58V30M35 22V30" /><rect x="25" y="3" width="20" height="11" /><rect x="3" y="31" width="17" height="10" /><rect x="27" y="31" width="16" height="10" /><rect x="50" y="31" width="17" height="10" /></>,
  progress: <><path d="M8 23H62M5 34H18M29 34H42M54 34H65" /><circle cx="8" cy="23" r="4" /><circle cx="35" cy="23" r="5" /><circle cx="61" cy="23" r="4" /></>,
  planning: <><path d="M5 7H66M5 22H66M5 37H66M15 5V41M35 5V41M55 5V41" /><rect x="8" y="9" width="30" height="6" /><rect x="24" y="24" width="28" height="6" /><rect x="46" y="34" width="17" height="6" /></>,
  steps: <><circle cx="9" cy="9" r="4" /><circle cx="9" cy="23" r="4" /><circle cx="9" cy="37" r="4" /><path d="M19 9H63M19 23H50M19 37H57M9 13V19M9 27V33" /></>,
  annotations: <><rect x="7" y="3" width="37" height="38" /><path d="M12 10H30M12 15H36M12 31H32" /><rect x="12" y="19" width="26" height="7" /><path d="M38 22H50L56 12" /><circle cx="59" cy="9" r="5" /></>,
  interaction: <><rect x="6" y="4" width="56" height="13" /><path d="m51 9 3 3 3-3" /><rect x="15" y="21" width="47" height="21" /><path d="M21 27H38M21 35H44m5-1 3 3 6-7" /></>,
  charts: <><path d="M4 4V39H68M8 31L25 20L40 25L61 7" /><circle cx="8" cy="31" r="2.8" /><circle cx="25" cy="20" r="2.8" /><circle cx="40" cy="25" r="2.8" /><circle cx="61" cy="7" r="2.8" /></>,
  tables: <><rect x="4" y="4" width="61" height="35" /><path d="M4 15H65M4 27H65M26 4V39M46 4V39" /><rect x="30" y="18" width="12" height="5" /><rect x="50" y="30" width="11" height="5" /></>,
}

export default function DevVisualizationCatalog({ catalog, query, onQueryChange, exampleLink, onOpen, lastExample }) {
  const inputRef = useRef(null)
  const results = filterVisualizationCatalog(catalog, query)
  const exampleCount = results.reduce((count, { examples }) => count + examples.length, 0)
  const clear = () => {
    onQueryChange('')
    inputRef.current?.focus()
  }

  return (
    <WorkbenchSection
      title="按问题选图"
      className="erp-dev-visualization__catalog"
      description={<span role="status">{results.length} 类 · {exampleCount} 个图例</span>}
      tools={
        <Input
          ref={inputRef}
          role="searchbox"
          aria-label="搜索问题或图名"
          data-visualization-focus="search"
          placeholder="搜索问题或图名"
          prefix={<SearchOutlined aria-hidden="true" />}
          suffix={query && <Button type="text" size="small" aria-label="清除搜索" icon={<CloseOutlined />} onClick={clear} />}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && query) {
              event.preventDefault()
              clear()
            }
          }}
        />
      }
    >
      {results.length ? (
        <div className="erp-dev-visualization__catalog-grid">
          {results.map(({ value, label, prompt, examples }) => {
            const first = resolveVisualizationExample(examples, lastExample[value])
            return (
              <section key={value} className="erp-dev-visualization__category" aria-labelledby={`visualization-category-${value}`}>
                <Link
                  to={exampleLink(value, first.value)}
                  onClick={(event) => onOpen(event, value, first.value)}
                  data-visualization-focus={`category-${value}`}
                  className="erp-dev-visualization__category-link"
                >
                  <div>
                    <p>{label}</p>
                    <h3 id={`visualization-category-${value}`}>{prompt}</h3>
                  </div>
                  <svg viewBox="0 0 70 44" aria-hidden="true">{THUMBNAILS[value]}</svg>
                </Link>
                <ul>
                  {examples.map(({ value: id, label: name, purpose }) => (
                    <li key={id}>
                      <Link
                        to={exampleLink(value, id)}
                        onClick={(event) => onOpen(event, value, id)}
                        data-visualization-focus={`example-${id}`}
                        aria-label={name}
                        aria-describedby={`visualization-purpose-${id}`}
                      >
                        <span>{name}</span>
                        <small id={`visualization-purpose-${id}`} className="erp-dev-visualization__example-purpose">{purpose}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      ) : (
        <WorkbenchEmpty title="没有匹配的图例" action={<Button onClick={clear}>清除搜索</Button>} />
      )}
    </WorkbenchSection>
  )
}

export function visualizationCatalogPrompt(value) {
  return QUESTIONS[value]
}
