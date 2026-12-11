import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CloseOutlined, LeftOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input } from 'antd'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { FilterPopoverLabel } from '@/common/components/overlay/AnchoredControlPopover.jsx'
import { defaultTaskCalendarDate, shiftCalendarMonth } from '@/erp/utils/workflowTaskCalendar.mjs'

const DEMO_TODAY = '2026-10-21'
const SOURCE_OPTIONS = [
  { value: '', label: '不限' },
  { value: '采购订单', label: '采购订单' },
  { value: '生产订单', label: '生产订单' },
]
const SORT_OPTIONS = ['默认排序', '截止最早', '等待最久'].map((label) => ({ value: label, label }))
const DAY_OPTIONS = [
  { value: '', label: '本月默认日期' },
  { value: '24', label: '24 日' },
  { value: '12', label: '12 日' },
]

function FilterResetExample({ tools, open, count, onToggle, onReset, children }) {
  const panelId = useId()
  const trigger = useRef(null)
  const panel = useRef(null)
  const close = useCallback(() => {
    onToggle(false)
    trigger.current?.focus({ preventScroll: true })
  }, [onToggle])
  useEffect(() => {
    const fields = panel.current
    if (!open || !fields) return undefined
    const dismiss = (event) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    fields.addEventListener('keydown', dismiss)
    return () => fields.removeEventListener('keydown', dismiss)
  }, [close, open])
  return (
    <>
      <div className="erp-design-filter-demo-bar">
        {tools}
        <div className="erp-design-filter-demo-toggle" role="group" aria-label="演示筛选操作">
          <Button
            ref={trigger}
            aria-controls={panelId}
            aria-expanded={open}
            aria-label={count ? `筛选，已应用 ${count} 项` : '筛选'}
            onClick={() => onToggle(!open)}
          >
            <FilterPopoverLabel count={count} />
          </Button>
          {count > 0 && (
            <Button
              aria-label="清空额外条件"
              icon={<CloseOutlined aria-hidden="true" />}
              onClick={() => {
                onReset(false)
                trigger.current?.focus({ preventScroll: true })
              }}
            />
          )}
        </div>
      </div>
      <section
        id={panelId}
        ref={panel}
        tabIndex={-1}
        aria-label="演示筛选条件"
        className="erp-design-filter-demo-fields"
        hidden={!open}
      >
        {children}
        <div className="erp-design-filter-demo-actions">
          <Button
            disabled={!count}
            onClick={() => {
              onReset(true)
              panel.current?.focus({ preventScroll: true })
            }}
          >
            重置筛选
          </Button>
          <Button onClick={close}>收起</Button>
        </div>
      </section>
    </>
  )
}

export default function DevUIDesignTaskFilterDemo({ question }) {
  const [keyword, setKeyword] = useState('毛绒')
  const [risk, setRisk] = useState(true)
  const [list, setList] = useState({ source: '采购订单', sort: '截止最早', open: true, result: '' })
  const [calendar, setCalendar] = useState({ month: DEMO_TODAY.slice(0, 7), day: '24', open: true, result: '' })
  const [conflict, setConflict] = useState({ selection: 'quick', result: '当前仅选超时快捷范围' })
  const updateList = (changes) => setList((current) => ({ ...current, result: '', ...changes }))
  const updateCalendar = (changes) => setCalendar((current) => ({ ...current, result: '', ...changes }))
  const resetResult = (open) => open ? '已重置，面板保持打开' : '已清空，面板收起'

  if (question === 'conflict') {
    const select = (selection, label) => setConflict((current) => current.selection === selection
      ? { selection: '', result: `已取消${label}` }
      : { selection, result: `最后选择${label}` })
    return (
      <section className="erp-design-filter-demo" aria-label="截止条件冲突演示">
        <div className="erp-design-filter-demo-bar">
          <FilterChip selected={conflict.selection === 'quick'} removable onClick={() => select('quick', '超时快捷范围')}>
            超时快捷范围
          </FilterChip>
          <FilterChip selected={conflict.selection === 'specific'} removable onClick={() => select('specific', '具体截止条件')}>
            具体截止条件
          </FilterChip>
          <Button onClick={() => setConflict({ selection: 'specific', result: '旧查询的冲突快捷范围已清除' })}>恢复含冲突的旧查询</Button>
        </div>
        <p className="erp-design-filter-demo-result" role="status">{conflict.result}</p>
        <p className="erp-design-filter-demo-note">依次点选时只保留最后一项。恢复旧查询时保留具体截止条件。</p>
      </section>
    )
  }

  const isCalendar = question === 'calendar'
  const calendarDefault = defaultTaskCalendarDate(calendar.month, DEMO_TODAY)
  const state = isCalendar ? calendar : list
  const count = isCalendar ? Number(Boolean(calendar.day)) : Number(Boolean(list.source)) + Number(list.sort !== '默认排序')
  const [year, month] = calendar.month.split('-')
  const stepMonth = (amount) => updateCalendar({ month: shiftCalendarMonth(calendar.month, amount), day: '' })
  return (
    <section className="erp-design-filter-demo" aria-label={isCalendar ? '日历日期演示' : '清空筛选演示'}>
      <FilterResetExample
        tools={isCalendar ? (
          <div className="erp-design-filter-demo-bar" role="group" aria-label="演示月份">
            <Button aria-label="上个月" icon={<LeftOutlined aria-hidden="true" />} onClick={() => stepMonth(-1)} />
            <strong>{year} 年 {Number(month)} 月</strong>
            <Button aria-label="下个月" icon={<RightOutlined aria-hidden="true" />} onClick={() => stepMonth(1)} />
          </div>
        ) : (
          <>
            <Input aria-label="示例搜索词" prefix={<SearchOutlined aria-hidden="true" />} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            <FilterChip selected={risk} removable onClick={() => setRisk((current) => !current)}>风险</FilterChip>
          </>
        )}
        open={state.open}
        count={count}
        onToggle={(open) => (isCalendar ? updateCalendar : updateList)({ open })}
        onReset={(open) => isCalendar
          ? updateCalendar({ day: '', open, result: resetResult(open) })
          : updateList({ source: '', sort: '默认排序', open, result: resetResult(open) })}
      >
        {isCalendar ? (
          <FilterChipGroup label="截止情况" value={calendar.day} options={DAY_OPTIONS} onChange={(day) => updateCalendar({ day })} />
        ) : (
          <>
            <FilterChipGroup label="单据类型" value={list.source} options={SOURCE_OPTIONS} onChange={(source) => updateList({ source })} />
            <FilterChipGroup label="排序" value={list.sort} options={SORT_OPTIONS} onChange={(sort) => updateList({ sort })} />
          </>
        )}
      </FilterResetExample>
      <p className="erp-design-filter-demo-result" role="status">
        {isCalendar
          ? `截止日期 ${calendar.day ? `${calendar.month}-${calendar.day}` : calendarDefault}`
          : `搜索 ${keyword || '无'}，${risk ? '风险快捷项已选' : '无快捷项'}。${list.source || '不限单据类型'} · ${list.sort}`}
        {state.result && `。${state.result}`}
      </p>
      <p className="erp-design-filter-demo-note">
        {isCalendar ? '两种清空均保留当前月份。示例今天为 2026-10-21。' : '顶部 × 收起面板，面板内重置继续展开。两种清空均保留搜索与快捷项。'}
      </p>
    </section>
  )
}
