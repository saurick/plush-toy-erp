import React, { useLayoutEffect, useRef } from 'react'
import { ApartmentOutlined, BookOutlined, CheckSquareOutlined, FolderOutlined, SafetyOutlined, SisternodeOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useLocation } from 'react-router-dom'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import { filterVisualizationEntries } from '../config/devVisualization.mjs'
import { VISUALIZATION_CHOICES_PATH, VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { DevDocumentReferenceLink, DevReadingLink } from './DevReadingNavigation.jsx'
import DevVisualizationSpecification, { isVisualizationReference, useVisualizationSpecification } from './DevVisualizationSpecification.jsx'
import { WorkbenchEmpty, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'

const TASK_ICONS = {
  业务结构: SisternodeOutlined,
  数据与架构: ApartmentOutlined,
  责任与治理: SafetyOutlined,
  测试与执行: CheckSquareOutlined,
  资源组织: FolderOutlined,
}

export default function DevVisualizationDirectory({ entries, tasks, query, task: requestedTask, onChange }) {
  const { state } = useLocation()
  const task = tasks.includes(requestedTask) ? requestedTask : ''
  const specification = useVisualizationSpecification()
  const tableViewport = useRef(null)
  const input = useRef(null)
  const results = filterVisualizationEntries(entries, task, query)
  const groups = Object.groupBy(results, (entry) => entry.task)
  const taskOptions = [{ label: '全部', value: 'all' }, ...tasks.map((value) => ({ label: value, value }))]
  const savedTableScroll = state?.flowRestoreFrame?.sourceContext?.visualizationTableScroll

  useLayoutEffect(() => {
    if (tableViewport.current && typeof savedTableScroll === 'number') {
      tableViewport.current.scrollLeft = savedTableScroll
    }
  }, [savedTableScroll])

  const captureSourceContext = () => ({ visualizationTableScroll: tableViewport.current?.scrollLeft })
  const reading = {
    fromLabel: '图形目录',
    directoryDestination: isVisualizationReference,
    captureSourceContext,
  }
  const clearFilters = () => {
    onChange({ q: '', task: '' })
    input.current?.focus()
  }

  return (
    <>
      <WorkbenchToolbar
        className="erp-dev-visualization__directory-toolbar"
        aria-label="图形目录筛选"
        tools={(
          <>
            <SearchInput
              className="erp-dev-visualization__directory-search"
              ref={input}
              allowClear
              placeholder="搜索问题、图名、呈现形式或入口"
              aria-label="搜索正式图形"
              value={query}
              onFilter={(value) => onChange({ q: value })}
            />
            <DevReadingLink {...reading} to={VISUALIZATION_CHOICES_PATH} buttonType="default" icon={<BookOutlined aria-hidden />}>
              怎么选图
            </DevReadingLink>
          </>
        )}
      >
        <div className="erp-dev-visualization__task-field">
          <label htmlFor="visualization-reading-task">阅读任务</label>
          <AppSelect
            id="visualization-reading-task"
            className="erp-dev-visualization__reading-task"
            aria-label="阅读任务"
            value={task || 'all'}
            options={taskOptions}
            virtual={false}
            allowClear={Boolean(task)}
            onChange={(value) => onChange({ task: value === 'all' ? '' : value })}
          />
        </div>
        <span className="erp-dev-visualization__result-count" role="status">{results.length} 个查看目的</span>
        {(task || query) && <Button type="link" size="small" onClick={clearFilters}>清除筛选</Button>}
      </WorkbenchToolbar>
      <WorkbenchSection
        className="erp-dev-visualization__directory"
        title="可视化目录"
        tools={<span>按阅读任务查正式图形</span>}
        footer={(
          <>
            <span>图名进入正式图形。点「规范」查看适用范围与查证依据。</span>
            <DevDocumentReferenceLink className="erp-dev-reading-link" path={VISUALIZATION_DOCUMENT} headingId="workbench-visualization-entries" fromLabel={reading.fromLabel} captureSourceContext={captureSourceContext}>
              规则源文档
            </DevDocumentReferenceLink>
          </>
        )}
      >
        {!entries.length ? (
          <WorkbenchNotice tone="error" title="图形目录暂不可用" description="可从规则源文档查看正式工作台入口。" />
        ) : results.length ? (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 窄屏表格可通过键盘横向滚动。
          <div className="erp-dev-tool-table-wrap" ref={tableViewport} tabIndex={0} role="region" aria-label="图形目录结果">
            <table className="erp-dev-visualization__directory-table" data-table-lines="fixed" aria-label="正式工作台图形目录">
              <colgroup><col /><col /><col /><col /></colgroup>
              <thead>
                <tr>
                  <th scope="col">查看目的</th>
                  <th scope="col">推荐可视化</th>
                  <th scope="col">所在工作台</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              {tasks.filter((name) => groups[name]).map((name) => {
                const group = groups[name]
                const TaskIcon = TASK_ICONS[name]
                return (
                  <tbody key={name} aria-label={name}>
                    <tr className="erp-dev-visualization__group">
                      <th scope="rowgroup" colSpan={4}>
                        {TaskIcon && <TaskIcon aria-hidden />}
                        <strong>{name}</strong>
                        <span className="erp-dev-visualization__group-count">{group.length} 项</span>
                      </th>
                    </tr>
                    {group.map((entry) => (
                      <tr key={entry.label}>
                        <th scope="row">{entry.question}</th>
                        <td>
                          <DevReadingLink {...reading} to={entry.links[0].to}>{entry.label}</DevReadingLink>
                          {entry.presentation ? (
                            <span className="erp-dev-visualization__form-label">{entry.presentation.label} · {entry.presentation.variant}</span>
                          ) : null}
                        </td>
                        <td className="erp-dev-visualization__workbench">
                          <span>{entry.workbench.tool}</span>
                          <span className="erp-dev-visualization__workbench-view">{entry.workbench.view}</span>
                        </td>
                        <td className="erp-dev-visualization__row-actions">
                          <Button type="link" size="small" {...specification.trigger(entry)}>规范</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                )
              })}
            </table>
          </div>
        ) : (
          <WorkbenchEmpty
            title="没有匹配的正式图形"
            description="可清除查询或调整阅读任务。"
            action={<Button onClick={() => { onChange({ q: '' }); input.current?.focus() }}>清除查询</Button>}
          />
        )}
      </WorkbenchSection>
      <DevVisualizationSpecification {...specification.drawer} reading={reading} />
    </>
  )
}
