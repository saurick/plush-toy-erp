import React, { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { DownOutlined, LeftOutlined, RightOutlined, ReloadOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import WorkflowTaskRouteTag from './WorkflowTaskRouteTag.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import useWorkflowTaskCalendarData from '../../hooks/useWorkflowTaskCalendarData.js'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import {
  calendarMonthDays,
  calendarYearPage,
  defaultTaskCalendarDate,
  shiftCalendarMonth,
  TASK_CALENDAR_MAX_YEAR,
  TASK_CALENDAR_MIN_YEAR,
  TASK_CALENDAR_PAGE_SIZE,
  TASK_CALENDAR_YEARS_PER_PAGE,
  taskCalendarSelectionMode,
} from '../../utils/workflowTaskCalendar.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { getWorkflowTaskReason } from '../../utils/workflowTaskBoard.mjs'
import { getWorkflowTaskReasonMeta } from '../../utils/workflowTaskReason.mjs'
import { buildWorkflowTaskResponsibilityItems } from '../../utils/workflowTaskEventPresentation.mjs'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowTaskReason from './WorkflowTaskReason.jsx'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import { message } from '@/common/utils/antdApp'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { usePageLoadFeedback } from '../PageLoadFeedback.jsx'
import './workflowTaskCalendar.css'

function CalendarMonth({ state, today, children }) {
  const year = Number(state.month.slice(0, 4))
  const title = `${year}年${Number(state.month.slice(5))}月`
  const [years, setYears] = useState(null)
  const trigger = useRef(null)
  const selectedYear = useRef(null)
  const wasChoosing = useRef(false)
  const choosing = Boolean(years)

  useLayoutEffect(() => {
    if (choosing) selectedYear.current?.focus({ preventScroll: true })
    else if (wasChoosing.current) trigger.current?.focus({ preventScroll: true })
    wasChoosing.current = choosing
  }, [choosing])

  const changeMonth = (amount) => {
    const month = shiftCalendarMonth(state.month, amount)
    state.change({ month, selection: defaultTaskCalendarDate(month, today) })
  }
  const chooseYear = (nextYear) => {
    setYears(null)
    if (nextYear !== year) changeMonth((nextYear - year) * 12)
  }

  return (
    <div className="workflow-task-calendar__month">
      <div className="workflow-task-calendar__dates" inert={choosing ? '' : undefined}>
        <div className="workflow-task-calendar__toolbar">
          <Button
            type="text"
            className="workflow-task-calendar__previous"
            aria-label="上个月"
            icon={<LeftOutlined aria-hidden="true" />}
            disabled={state.month === `${TASK_CALENDAR_MIN_YEAR}-01`}
            onClick={() => changeMonth(-1)}
          />
          <button
            type="button"
            ref={trigger}
            className="workflow-task-calendar__year-trigger"
            aria-label={`${title}，选择年份`}
            aria-expanded={choosing}
            onClick={() => setYears(calendarYearPage(year))}
          >
            <strong aria-live="polite">{title}</strong>
            <DownOutlined aria-hidden="true" />
          </button>
          <div className="workflow-task-calendar__navigation">
            <Button
              type="text"
              aria-label="下个月"
              icon={<RightOutlined aria-hidden="true" />}
              disabled={state.month === `${TASK_CALENDAR_MAX_YEAR}-12`}
              onClick={() => changeMonth(1)}
            />
            <Button
              type="text"
              className="erp-icon-action workflow-task-calendar__today"
              icon={recordActionIcons.delivery}
              onClick={() => state.change({ month: today.slice(0, 7), selection: today })}
            >
              今天
            </Button>
          </div>
        </div>
        {children}
      </div>
      {years && (
        <div
          className="workflow-task-calendar__year-picker"
          role="group"
          aria-label="选择年份"
          onKeyDownCapture={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setYears(null)
          }}
        >
          <div className="workflow-task-calendar__year-heading">
            <strong>选择年份</strong>
            <Button className="erp-icon-action" icon={recordActionIcons.close} type="text" autoInsertSpace={false} onClick={() => setYears(null)}>取消</Button>
          </div>
          <div className="workflow-task-calendar__years">
            {years.map((value) => (
              <button
                key={value}
                type="button"
                className="workflow-task-calendar__year"
                ref={value === year ? selectedYear : null}
                aria-pressed={value === year}
                onClick={() => chooseYear(value)}
              >
                <span>{value}年</span>
              </button>
            ))}
          </div>
          <div className="workflow-task-calendar__year-pages">
            <Button
              type="text"
              icon={<LeftOutlined aria-hidden="true" />}
              disabled={years[0] === TASK_CALENDAR_MIN_YEAR}
              onClick={() => setYears(calendarYearPage(years[0] - 1))}
            >
              前{TASK_CALENDAR_YEARS_PER_PAGE}年
            </Button>
            <span aria-live="polite">{years[0]} – {years.at(-1)}</span>
            <Button
              type="text"
              icon={<RightOutlined aria-hidden="true" />}
              iconPosition="end"
              disabled={years.at(-1) === TASK_CALENDAR_MAX_YEAR}
              onClick={() => setYears(calendarYearPage(years.at(-1) + 1))}
            >
              后{TASK_CALENDAR_YEARS_PER_PAGE}年
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function WorkflowTaskCalendarContent({
  state,
  data,
  keyword,
  onOpenTask,
  mobile = false,
  scrollRef,
  active = true,
}) {
  const { calendar, monthCalendar, items, hasMore, loading, appending, appendError, load, handleRefresh } = data
  const { registerPageRefresh } = useBusinessPageContext() || {}
  const latestRefresh = useRef(handleRefresh)
  useLayoutEffect(() => {
    latestRefresh.current = handleRefresh
  }, [handleRefresh])
  useLayoutEffect(() => {
    if (!mobile && active) return registerPageRefresh?.(() => latestRefresh.current())
  }, [mobile, active, registerPageRefresh])
  const error = data.error || (!mobile ? appendError : '')
  const mode = taskCalendarSelectionMode(state.selection)
  const selectionCount =
    calendar?.total ??
    (mode === 'date' && monthCalendar ? monthCalendar.days[state.selection] || 0 : monthCalendar?.[mode])
  const today = currentBusinessDate()
  const loadFeedback = usePageLoadFeedback({
    error: error || appendError,
    retry: () => load(Boolean(mobile && appendError && !error)),
    enabled: active,
  })

  const moreLabel = hasMore ? `继续加载 · 已显示 ${items.length} / ${calendar.total} 项` : ''
  const dayTitle =
    state.selection === 'overdue'
      ? '已逾期待办'
      : state.selection === 'undated'
        ? '未设置截止日期'
        : `${Number(state.selection.slice(5, 7))} 月 ${Number(state.selection.slice(8))} 日到期`
  return (
    <section
      className={`workflow-task-calendar${mobile ? ' workflow-task-calendar--mobile' : ''}`}
      aria-label="待办日历"
    >
      {(!mobile || mode === 'date') && (
        <CalendarMonth state={state} today={today}>
          <div className="workflow-task-calendar__week" aria-hidden="true">
            {['一', '二', '三', '四', '五', '六', '日'].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div
            className="workflow-task-calendar__grid"
            aria-label="按截止日期选择待办"
          >
            {calendarMonthDays(state.month).map((day, index) =>
              day ? (
                <button
                  key={day}
                  type="button"
                  className="workflow-task-calendar__day"
                  data-date={day}
                  aria-label={`${day}，${monthCalendar ? `${monthCalendar.days[day] || 0} 项待办` : error ? '数量暂不可用' : '数量读取中'}`}
                  aria-current={day === today ? 'date' : undefined}
                  aria-pressed={state.selection === day}
                  onClick={() => state.change({ selection: day })}
                >
                  <span className="workflow-task-calendar__date">
                    <span className="workflow-task-calendar__number">
                      {Number(day.slice(8))}
                    </span>
                  </span>
                  {monthCalendar?.days[day] > 0 && (
                    <small
                      className="workflow-task-calendar__count"
                      aria-hidden="true"
                    >
                      {monthCalendar.days[day] > 99
                        ? '99+'
                        : `${monthCalendar.days[day]} 项`}
                    </small>
                  )}
                </button>
              ) : (
                <span key={`blank-${index}`} />
              )
            )}
          </div>
        </CalendarMonth>
      )}
      <div className="workflow-task-calendar__agenda" aria-busy={loading}>
        <div className="workflow-task-calendar__heading">
          <strong>
            {dayTitle}
            {selectionCount !== undefined ? ` · ${selectionCount} 项` : ''}
          </strong>
          {mobile && (
            <Button
              aria-label="刷新待办日历"
              aria-busy={loading}
              icon={<ReloadOutlined aria-hidden="true" />}
              onClick={async () => {
                if (await handleRefresh()) {
                  message.success({ key: 'workflow-task-calendar-refresh', content: '待办日历已刷新' })
                }
              }}
              disabled={loading}
              loading={loading && Boolean(calendar) && !appending ? { delay: 180 } : false}
            />
          )}
        </div>
        {loadFeedback.visible && error && (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button
                className="erp-icon-action"
                icon={recordActionIcons.reload}
                loading={loading || loadFeedback.retrying}
                onClick={loadFeedback.retry}
              >
                重新加载
              </Button>
            }
          />
        )}
        <Spin spinning={!calendar && !error} delay={180} tip="正在读取待办…">
          <div className="workflow-task-calendar__results">
            {calendar && !items.length && !error ? (
              <Empty
                description="当前筛选下暂无待办"
              />
            ) : null}
            <div className="workflow-task-calendar__items">
              {items.map((task) => (
                <BusinessCard
                  mobile={mobile}
                  key={task.id}
                  className="workflow-task-calendar__task"
                  label={`查看${getWorkflowTaskDisplayName(task)}详情`}
                  data-task-id={task.id}
                  onOpen={() => onOpenTask(task)}
                >
                  <WorkflowTaskIdentity
                    task={task}
                    keyword={keyword}
                    compact
                    layout="card"
                    copyable={false}
                    showTaskName
                    status={<><WorkflowTaskRouteTag task={task} /><span>{task.task_status_key === WorkflowTaskStatus.BLOCKED ? '受阻' : '待处理'}</span></>}
                    source={<WorkflowTaskSource task={task} copyable={false} showUnavailable={false} />}
                  />
                  {!mobile && getWorkflowTaskReason(task) ? <div className="workflow-task-calendar__reason">{getWorkflowTaskReason(task)}</div> : null}
                  <BusinessCard.Footer>
                    <span>{buildWorkflowTaskResponsibilityItems(task).slice(0, 2).map((item) => item.value).join(' · ')}</span>
                    <WorkflowTaskTiming task={task} includeKeys={['due', 'ended']} />
                  </BusinessCard.Footer>
                  {mobile ? <WorkflowTaskReason meta={getWorkflowTaskReasonMeta(task)} /> : null}
                </BusinessCard>
              ))}
            </div>
            {mobile ? calendar && (
              <MobileListContinuation
                scrollRef={scrollRef}
                active={active && !error && (!appendError || loadFeedback.visible)}
                waiting={loading}
                hasMore={hasMore}
                loading={appending}
                error={loadFeedback.visible ? appendError : ''}
                loaded={items.length}
                total={calendar.total}
                batchSize={TASK_CALENDAR_PAGE_SIZE}
                unit="项"
                onMore={() => load(true)}
                onRetry={loadFeedback.retry}
              />
            ) : hasMore ? (
              <div className="workflow-task-calendar__tail">
                <Button
                  className="erp-icon-action"
                  icon={recordActionIcons.more}
                  onClick={() => load(true)}
                  aria-label={moreLabel}
                  aria-busy={appending}
                  loading={appending}
                  disabled={loading && !appending}
                >
                  {moreLabel}
                </Button>
              </div>
            ) : null}
          </div>
        </Spin>
      </div>
    </section>
  )
}

export default function WorkflowTaskCalendar({ state, query, scopeKey, refreshKey, ...props }) {
  const data = useWorkflowTaskCalendarData({ state, query, scopeKey, refreshKey })
  return <WorkflowTaskCalendarContent {...props} state={state} data={data} keyword={query.keyword} />
}
