import React, { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useOutletContext } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import SearchInput from '@/common/components/SearchInput'
import { filterVisualizationEntries } from '../config/devVisualization.mjs'
import { readFigureEvidence, usageLabels } from '../config/devFigureUsage.mjs'
import { VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { resolveDevDocsMarkdownHref } from '../pages/devDocsNavigation.mjs'
import { resolveErpPageHref } from '../config/devRoutes.mjs'
import { DevDocumentReferenceLink, DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchEmpty, WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'
import DevVisualizationSpecification, { isVisualizationReference, useVisualizationSpecification } from './DevVisualizationSpecification.jsx'
import DevFigureSample from './DevFigureSample.jsx'

function EvidenceRow({ label, children }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>
}

function FigureDetail({ item, reading, onSpec }) {
  const [primary, ...others] = item.links
  const erp = primary?.to.startsWith('/erp/')
  const erpLink = ({ name, to }) => {
    const erpHref = resolveErpPageHref(to)
    return erpHref ? <a key={to} className="erp-dev-reading-link" href={erpHref} target="_blank" rel="noreferrer">打开 ERP · {name}</a>
      : <span key={to}>当前环境未连接 ERP · {name}</span>
  }
  const { callers, scenarios, missingCallers, missingScenarios } = readFigureEvidence(item.sources)
  return (
    <WorkbenchSection
      className="erp-figure-detail"
      title={item.label}
      tools={item.forms && <ToolbarButton onClick={(event) => onSpec(item, event.currentTarget)}>查看规范</ToolbarButton>}
    >
      <div className="erp-figure-detail__intro">
        <strong>{item.question}</strong>
        <p>{item.interaction}</p>
      </div>
      <DevFigureSample key={item.id} item={item} />
      <dl className="erp-figure-detail__facts">
        {item.kind && <EvidenceRow label="图种与用途">{item.kind} · {item.task}</EvidenceRow>}
        <EvidenceRow label="引用状态">{usageLabels[item.status]}</EvidenceRow>
        {primary && (
          <EvidenceRow label="使用位置">
            <span>{item.workbench.tool} › {item.workbench.view}</span>
            {erp ? item.links.map(erpLink) :
            <DevReadingLink {...reading} to={primary.to}>{item.label}</DevReadingLink>}
          </EvidenceRow>
        )}
        {item.doc && (
          <EvidenceRow label="文档图源">
            <DevDocumentReferenceLink {...reading} path={item.doc.path} headingId={item.doc.anchor}>{item.doc.path} #{item.doc.anchor}</DevDocumentReferenceLink>
          </EvidenceRow>
        )}
        {others.length > 0 && !erp && !item.doc && (
          <EvidenceRow label="辅助查阅">
            {others.map(({ name, to }) => isVisualizationReference(to)
              ? <DevReadingLink key={to} {...reading} to={to}>{name}</DevReadingLink>
              : <DevDocumentReferenceLink key={to} {...reading} {...resolveDevDocsMarkdownHref(to, VISUALIZATION_DOCUMENT)}>{name}</DevDocumentReferenceLink>)}
          </EvidenceRow>
        )}
        {item.sources.length > 0 && <EvidenceRow label="绘图位置">{item.sources.map(({ file, line }, i) => <code key={i}>web/src/{file}:{line}</code>)}</EvidenceRow>}
        {(missingCallers || callers.length > 0) && (
          <EvidenceRow label="模块引用">
            {missingCallers && <span role="status">引用信息不完整，请刷新页面后再核对。</span>}
            {!missingCallers && <span>{callers.length} 处引入 · 共用模块不重复计入图形使用数</span>}
            {callers.map((location) => <code key={location}>{location}</code>)}
          </EvidenceRow>
        )}
        {item.sources.length > 0 && (
          <EvidenceRow label="验证场景">
            {missingScenarios && <span role="status">验证场景信息不完整，请刷新页面后再核对。</span>}
            {!missingScenarios && !scenarios.length && '绘图清单未关联场景'}
            {scenarios.map((name) => <code key={name}>{name}</code>)}
          </EvidenceRow>
        )}
      </dl>
      <small className="erp-figure-caption">按当前源码定位。场景登记不代表验证通过，未发现引用不能证明历史上从未使用。</small>
    </WorkbenchSection>
  )
}

export default function DevFigureLibrary({ rows, query, task, onChange }) {
  const { state, search } = useLocation()
  const params = new URLSearchParams(search)
  const toolbar = useOutletContext()
  const input = useRef(null)
  const directory = useRef(null)
  const specification = useVisualizationSpecification()
  const usage = Object.hasOwn(usageLabels, params.get('usage')) ? params.get('usage') : null
  const groupBy = params.get('group') === 'task' ? 'task' : 'kind'
  const tasks = [...new Set(rows.map((row) => row.task))]
  const matches = filterVisualizationEntries(rows, task, query)
  const shown = matches.filter((row) => usage ? row.status === usage : row.task !== '绘图位置' || task || query.trim())
  const groups = Object.groupBy(shown, (row) => row[groupBy] ?? (row.task === '绘图位置' ? '绘图位置' : '图种待核对'))
  const selected = shown.find((row) => row.id === params.get('item')) ?? shown[0]
  const usageOptions = [{ label: '返回图形目录', selectedLabel: '图形目录', value: 'all' },
    ...Object.entries(usageLabels).map(([value, name]) => ({
      value, label: `${name} ${matches.filter((row) => row.status === value).length}`, selectedLabel: name,
    }))]
  const restoreTop = state?.flowRestoreFrame?.sourceContext?.figureTop
  useLayoutEffect(() => {
    if (directory.current && typeof restoreTop === 'number') directory.current.scrollTop = restoreTop
    else if (directory.current && selected) {
      const current = directory.current.querySelector('[aria-current="true"]')
      if (current) {
        const bounds = directory.current.getBoundingClientRect()
        const rect = current.getBoundingClientRect()
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) directory.current.scrollTop += rect.top - bounds.top
      }
    }
  }, [restoreTop, selected, groupBy])
  const reading = {
    fromLabel: '图形目录',
    directoryDestination: isVisualizationReference,
    captureSourceContext: () => ({ figureTop: directory.current?.scrollTop }),
  }
  function filter(changes) { onChange({ item: null, ...changes }) }
  function clear() { filter({ task: null, q: null, usage: null }); input.current?.focus() }
  return (
    <>
      {toolbar && createPortal(
        <div className="erp-dev-visualization__directory-toolbar" role="group" aria-label="图形目录筛选">
          <Segmented
            aria-label="目录分组"
            hierarchy="secondary"
            options={[{ value: 'kind', label: '按图种' }, { value: 'task', label: '按用途' }]}
            value={groupBy}
            onChange={(value) => onChange({ group: value === 'task' ? value : null, item: selected?.id })}
          />
          <FixedFilterPicker
            label="阅读任务"
            value={task || 'all'}
            options={[{ label: '全部', selectedLabel: '全部任务', value: 'all' }, ...tasks.map((value) => ({ label: value, value }))]}
            onChange={(value) => filter({ task: value === 'all' ? null : value })}
          />
          <FixedFilterPicker
            label="引用检查"
            value={usage || 'all'}
            options={usageOptions}
            onChange={(value) => filter({ usage: value === 'all' ? null : value })}
          />
          <ToolbarButton onClick={() => onChange({ layout: 'table', task: null, q: null, usage: null, item: null })}>用途速查</ToolbarButton>
          {(query || task || usage) && <ToolbarButton onClick={() => clear()}>清除筛选</ToolbarButton>}
          <SearchInput ref={input} allowClear aria-label="搜索正式图形" placeholder="搜索图种、用途、图名或文件" value={query} onFilter={(q) => filter({ q })} />
        </div>, toolbar)}
      {state?.documentFigureUnavailable && <WorkbenchNotice tone="warning" title="原专题图已不可用" description="已返回图形目录，可以继续查找。" />}
      <SplitLayout
        className="erp-figure-library"
        resizable
        label="调整图形目录宽度"
        controls="figure-directory"
        storageKey="plush_dev_figure_directory_width"
        initialRatio={0.29}
        min={228}
        max={450}
        minOther={480}
        stackAt={730}
      >
        <Directory id="figure-directory" aria-label="图形目录" title={<strong>{usage || query || task ? '匹配结果' : '图形目录'} · {shown.length}</strong>} scopeKey={[groupBy, task, usage, query].join(':')}>
          <div className="erp-directory-list" ref={directory}>
            {Object.entries(groups).map(([name, group]) => (
              <DirectoryGroup key={name} label={<>{name} <small className="erp-figure-caption">{group.length}</small></>}>
                {group.map((row) => (
                  <DirectoryItem key={row.id} data-figure-id={row.id} aria-current={selected === row ? 'true' : undefined} onClick={() => onChange({ item: row.id })}>
                    <span>{row.label}</span><small className="erp-figure-caption" data-usage={row.status}>{usageLabels[row.status]}</small>
                  </DirectoryItem>
                ))}
              </DirectoryGroup>
            ))}
          </div>
          <DevDocumentReferenceLink {...reading} path={VISUALIZATION_DOCUMENT} headingId="workbench-visualization-entries">规则源文档</DevDocumentReferenceLink>
        </Directory>
        {selected ? <FigureDetail key={selected.id} item={selected} reading={reading} onSpec={specification.open} />
          : <WorkbenchEmpty title={usage === 'unused' ? '当前范围未发现孤立绘图文件' : '没有匹配的图形'} description="可调整阅读任务、引用状态或关键词。" action={<ToolbarButton onClick={() => clear()}>清除筛选</ToolbarButton>} />}
      </SplitLayout>
      <DevVisualizationSpecification {...specification.drawer} />
    </>
  )
}
