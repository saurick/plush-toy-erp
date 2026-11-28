import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Tag, Typography } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Pagination from '@/common/components/pagination/AppPagination'
import SearchInput from '@/common/components/SearchInput'
import { DEV_TESTING_SOURCE_INDEX_API, DEV_TESTING_SOURCE_LINES_API } from '../config/devTestingProjectReader.mjs'
import useDevTestingProjectRead from '../hooks/useDevTestingProjectRead.mjs'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-process-map.css'

const CASE_KINDS = [
  { value: 'all', label: '全部' },
  { value: 'go', label: 'Go' },
  { value: 'web', label: 'Web' },
  { value: 'scripts', label: '工程脚本' },
  { value: 'browser', label: '浏览器场景' },
]

function SourceExcerpt({ item, close, heading, reopenIndex }) {
  const [line, setLine] = useState(item.line)
  const request = new URLSearchParams({ source: item.source, line: String(line), version: item.version })
  const reading = useDevTestingProjectRead(DEV_TESTING_SOURCE_LINES_API, request.toString())
  const { data } = reading
  const lastLine = data ? data.from + data.rows.length - 1 : null
  return (
    <WorkbenchSection flat className="erp-dev-testing-source-catalog__excerpt" aria-labelledby="testing-source-title">
      <div className="erp-dev-testing-source-catalog__excerpt-header">
        <h3 id="testing-source-title" ref={heading} tabIndex={-1}>{item.title}</h3>
        <Button size="small" onClick={close}>返回用例列表</Button>
      </div>
      <Typography.Text copyable={{ text: `${item.file}:${item.line}`, tooltips: ['复制文件和行号', '已复制'] }}>
        <code>{item.file}:{item.line}</code>
      </Typography.Text>
      {item.catalogOnly ? <p>当前入口定位到文件，具体场景由登记器或该文件的测试定义展开。</p> : null}
      {item.dynamic ? <p>此处定位到动态名称的源码声明，具体展开名称以实际运行记录为准。</p> : null}
      {reading.loading ? <WorkbenchNotice tone="loading" title="正在读取所选源码" /> : null}
      {reading.error ? (
        <WorkbenchNotice
          tone="error"
          title={reading.error.message}
          action={reading.error.status === 409
          ? <Button onClick={reopenIndex}>重新读取用例目录</Button>
          : <Button onClick={reading.reload}>重新读取源码</Button>}
        />
      ) : null}
      {data ? (
        <>
          {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 使用键盘滚动所选源码的长行。 */}
          <pre className="erp-dev-testing-source-catalog__code" tabIndex={0} aria-label="测试源码片段">
            {data.rows.map((text, index) => {
              const number = data.from + index
              return <span key={number} data-selected={number === item.line}><span aria-hidden="true">{number}</span><code>{text}</code></span>
            })}
          </pre>
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
          <div className="erp-dev-testing-source-catalog__range">
            <span>第 {data.from}–{lastLine} 行，共 {data.totalLines} 行</span>
            <Button size="small" disabled={data.from <= 1} onClick={() => setLine(Math.max(1, data.from - data.rows.length + 6))}>前一段</Button>
            <Button size="small" disabled={lastLine >= data.totalLines} onClick={() => setLine(Math.min(data.totalLines, lastLine + 7))}>后一段</Button>
          </div>
        </>
      ) : null}
    </WorkbenchSection>
  )
}

export default function DevTestingSourceCatalog() {
  const [params, setParams] = useDevTestingReportSearch()
  const [selected, setSelected] = useState(null)
  const heading = useRef(null)
  const trigger = useRef(null)
  const searchInput = useRef(null)
  const kind = CASE_KINDS.some(({ value }) => value === params.get('kind')) ? params.get('kind') : 'all'
  const query = (params.get('q') || '').slice(0, 200)
  const rawPage = params.get('sourcePage') || '1'
  const page = /^\d{1,5}$/u.test(rawPage) && Number(rawPage) >= 1 && Number(rawPage) <= 25_000 ? rawPage : '1'
  const args = new URLSearchParams({ kind, q: query, page })
  const listing = useDevTestingProjectRead(DEV_TESTING_SOURCE_INDEX_API, args.toString())
  const { data } = listing

  useLayoutEffect(() => {
    if (selected) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [selected])

  const applyFilter = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'sourcePage') next.delete('sourcePage')
    setSelected(null)
    setParams(next, { replace: true })
  }
  const closeSource = () => {
    setSelected(null)
    if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
    else searchInput.current?.focus({ preventScroll: true })
  }
  const reopenIndex = () => {
    setSelected(null)
    listing.reload()
    searchInput.current?.focus({ preventScroll: true })
  }

  return (
    <WorkbenchSection flat title="全项目测试源码" className="erp-dev-testing-source-catalog" aria-busy={listing.loading}>
      <WorkbenchToolbar>
        <FilterChipGroup label="测试来源" value={kind} options={CASE_KINDS} onChange={(value) => applyFilter('kind', value === 'all' ? '' : value)} />
        <SearchInput
          ref={searchInput}
          aria-label="搜索测试源码"
          placeholder="搜用例名、场景名或文件"
          allowClear
          maxLength={200}
          value={query}
          onSearch={(value) => applyFilter('q', value)}
        />
      </WorkbenchToolbar>
      {listing.loading ? <WorkbenchNotice tone="loading" title="正在读取测试源码索引" /> : null}
      {listing.error ? <WorkbenchNotice tone="error" title={listing.error.message} action={<Button onClick={listing.reload}>重新读取</Button>} /> : null}
      {selected ? (
        <SourceExcerpt key={`${selected.source}:${selected.line}:${selected.column || 1}`} item={selected} heading={heading} close={closeSource} reopenIndex={reopenIndex} />
      ) : null}
      {data ? (
        <>
          {data.unavailable ? <WorkbenchNotice tone="warning" title={`${data.unavailable} 个文件无法完整索引`} description="可用文件和已有源码定位仍可查询。" /> : null}
          {!data.browserAvailable ? <WorkbenchNotice tone="warning" title="当前执行端无法读取浏览器场景登记" /> : null}
          {data.items.length ? (
            <ul className="erp-dev-testing-source-catalog__list" aria-label="测试用例与源码位置">
              {data.items.map((item) => (
                <li key={`${item.source}:${item.line}:${item.column || 1}:${item.title}`}>
                  <Button
                    type="link"
                    aria-expanded={selected === item}
                    onClick={(event) => {
                    trigger.current = event.currentTarget
                    setSelected(item)
                  }}
                  >
                    {item.title}
                  </Button>
                  <code>{item.file}:{item.line}</code>
                  {item.dynamic ? <Tag>动态名称</Tag> : item.catalogOnly ? <Tag>文件入口</Tag> : null}
                </li>
              ))}
            </ul>
          ) : <Empty description="没有匹配的用例或文件" />}
          <Pagination
            current={data.page}
            pageSize={data.pageSize}
            total={data.total}
            showSizeChanger={false}
            hideOnSinglePage
            onChange={(value) => applyFilter('sourcePage', String(value))}
          />
        </>
      ) : null}
    </WorkbenchSection>
  )
}
