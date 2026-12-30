import React from 'react'
import { ArrowRightOutlined } from '@ant-design/icons'
import { Button, Card, Space, Typography } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { taskBoardStatusTags } from '../../utils/workflowTaskStatusTags.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { buildWorkflowTaskResponsibilityItems } from '../../utils/workflowTaskEventPresentation.mjs'
import Table from '@/common/components/table/AppTable'
import useBusinessListStickyHeader from '../business-list/useBusinessListStickyHeader.js'
import FilterChip from '@/common/components/navigation/FilterChip'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowTaskStatusTag from './WorkflowTaskStatusTag.jsx'
import { openWorkflowTaskRow } from '../../utils/workflowTaskEntry.mjs'
import { BusinessSearchInput, PageHeaderCard } from '../business-list/BusinessListLayout.jsx'
import {
  TASK_BOARD_QUICK_OPTIONS,
  getWorkflowTaskReason,
  getWorkflowTaskStatusRiskTags,
  readWorkflowTaskTimeSort,
  workflowTaskTimeColumnSort,
} from '../../utils/workflowTaskBoard.mjs'

const { Paragraph, Text, Title } = Typography

export function TaskBoardSearch({ value, onSearch }) {
  const search = { value, onSearch }
  return (
    <BusinessSearchInput
      placeholder="搜单号、产品、物料"
      searchHint="可搜索：任务编号、任务、单号、产品、款号、物料、处理原因"
      showSearchScope
      {...search}
    />
  )
}

export function TaskBoardProgressRail({
  value,
  counts,
  countError,
  onChange,
  mode,
}) {
  return (
    <div className="erp-task-progress-rail" role="group" aria-label={mode === 'risk' ? '关注事项' : '任务分类'}>
      {TASK_BOARD_QUICK_OPTIONS[mode].map(({ value: option, label }) => {
        const count = counts[option]
        const description = count === null ? '切换后查看数量' : count !== undefined ? `共 ${count} 项` : countError ? '数量暂不可用' : '数量读取中'
        return (
          <FilterChip
            key={option}
            data-lane={option}
            className="erp-task-progress-rail__item erp-filter-chip--reserve-clear"
            selected={value === option}
            removable={option !== 'all'}
            aria-label={`${label}，${description}`}
            onClick={() => onChange(value === option ? 'all' : option)}
          >
            <span className="erp-task-progress-rail__label">{label}</span>
            <strong className="erp-task-progress-rail__value">{count ?? '—'}</strong>
          </FilterChip>
        )
      })}
    </div>
  )
}

const PRODUCT_CORE_REVIEW_ENTRIES = Object.freeze([
  {
    key: 'sales-orders',
    title: '销售订单',
    path: '/erp/sales/project-orders/sales-orders',
    description: '查看销售订单状态、可用操作和填写内容。',
  },
  {
    key: 'bom',
    title: '物料清单（BOM）/ 产品工程',
    path: '/erp/purchase/material-bom',
    description: '查看产品结构、材料用量、损耗和版本状态。',
  },
  {
    key: 'purchase',
    title: '采购与入库',
    path: '/erp/purchase/accessories',
    description: '查看采购订单与入库办理条件。',
  },
  {
    key: 'outsourcing',
    title: '委外加工',
    path: '/erp/outsourcing/orders',
    description: '查看加工合同、工序、回货和质检的衔接方式。',
  },
  {
    key: 'shipment',
    title: '出货与库存',
    path: '/erp/warehouse/shipments',
    description: '查看出货放行、出库、库存和应收的办理顺序。',
  },
])

const PRODUCT_CORE_CONTROL_ENTRIES = Object.freeze([
  {
    key: 'print',
    title: '模板打印中心',
    path: '/erp/print-center',
    description: '查看可用打印模板和客户默认内容。',
  },
  {
    key: 'permissions',
    title: '权限管理',
    path: '/erp/system/permissions',
    description: '维护员工账号、岗位和功能权限。',
  },
  {
    key: 'audit',
    title: '操作审计日志',
    path: '/erp/system/audit-logs',
    description: '查看客户业务设置变更和系统管理操作记录。',
  },
])

export function ProductCoreDashboard({ onNavigate }) {
  return (
    <section aria-label="业务汇总" className="erp-dashboard-page erp-business-page-layout">
      <PageHeaderCard compact title="业务汇总" />
      <ProductCoreEntries onNavigate={onNavigate} />
    </section>
  )
}

function ProductCoreEntries({ onNavigate }) {
  return (
    <Card
      className="erp-dashboard-card erp-product-core-dashboard"
      variant="borderless"
      data-product-core-dashboard="true"
    >
      <div className="erp-product-core-dashboard__hero">
        <div>
          <Title level={3} className="erp-command-center-hero-title">
            系统功能总览
          </Title>
          <Paragraph className="erp-dashboard-summary">
            功能预览：尚未连接客户环境，不显示客户业务数据。
          </Paragraph>
        </div>
      </div>

      <div className="erp-product-core-dashboard__grid">
        <section className="erp-product-core-panel">
          <div className="erp-product-core-panel__head">
            <Title level={5}>业务功能</Title>
          </div>
          <div className="erp-product-core-entry-grid">
            {PRODUCT_CORE_REVIEW_ENTRIES.map((entry) => (
              <button
                type="button"
                key={entry.key}
                className="erp-product-core-entry"
                onClick={() => onNavigate(entry.path)}
              >
                <strong className="erp-icon-action">{recordActionIcons.openSource}{entry.title}</strong>
                <span>{entry.description}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="erp-product-core-panel">
          <div className="erp-product-core-panel__head">
            <Title level={5}>系统设置</Title>
          </div>
          <Space direction="vertical" size={10} className="erp-dashboard-block">
            {PRODUCT_CORE_CONTROL_ENTRIES.map((entry) => (
              <div className="erp-command-center-focus-item" key={entry.key}>
                <div className="erp-command-center-focus-copy">
                  <Text strong>{entry.title}</Text>
                  <Text type="secondary">{entry.description}</Text>
                </div>
                <Button className="erp-icon-action" icon={recordActionIcons.openSource} size="small" onClick={() => onNavigate(entry.path)}>
                  进入
                </Button>
              </div>
            ))}
          </Space>
        </section>
      </div>
    </Card>
  )
}

export function getWorkflowTaskStableKey(task) {
  return String(task?.id || task?.task_code || '')
}

export function TaskTitleEntry({
  task,
  onOpenTask,
  compact = false,
}) {
  const name = getWorkflowTaskDisplayName(task)
  return (
    <button
      data-business-cell-interaction="task-identity"
      type="button"
      className={`erp-task-title-entry${compact ? ' erp-task-title-entry--compact' : ''}`}
      aria-label={`查看${name}详情`}
      aria-haspopup="dialog"
      data-task-entry
      onClick={(event) => {
        event.stopPropagation()
        event.currentTarget.focus({ preventScroll: true })
        onOpenTask(task)
      }}
    >
      <span>{name}</span>
      <ArrowRightOutlined aria-hidden="true" />
    </button>
  )
}

export function openTaskTableRow(event, task, onOpenTask) {
  openWorkflowTaskRow(event, () => onOpenTask(task))
}

export function TaskLane({ lane, keyword = '', loading = false, sort, onSort, onOpenTask, emptyText, snapshotAt }) {
  const tableRef = React.useRef(null)
  const { sticky, railToggle } = useBusinessListStickyHeader(tableRef, true)
  const nowMs = snapshotAt ? snapshotAt * 1000 : undefined
  return (
    <section
      ref={tableRef}
      className={`erp-task-board-lane erp-task-board-lane--${lane.key} erp-task-board-lane--focused`}
      aria-label={lane.title}
      aria-busy={loading}
    >
      {railToggle}
      <Table
        className="erp-work-center-table"
        sticky={sticky}
        scrollToolbar
        size="middle"
        rowKey={getWorkflowTaskStableKey}
        loading={loading}
        dataSource={lane.tasks}
        scroll={{ x: 1040 }}
        rowClassName="erp-task-table-row"
        columns={[
          {
            align: 'left',
            title: '任务与关联内容',
            key: 'identity',
            width: '34%',
            render: (_, task) => (
              <div className="erp-workbench-task-cell">
                <WorkflowTaskIdentity
                  task={task}
                  keyword={keyword}
                  compact
                  layout="table"
                  showTaskName
                  source={<WorkflowTaskSource task={task} showUnavailable={false} />}
                  renderCompactTitle={() => (
                    <TaskTitleEntry task={task} onOpenTask={onOpenTask} compact />
                  )}
                />
              </div>
            ),
          },
          {
            align: 'left',
            title: '任务时间',
            key: 'time',
            ...workflowTaskTimeColumnSort(sort, '按任务时间排序：待办看截止时间，已结束看结束时间'),
            width: '18%',
            render: (_, task) => (
              <div className="erp-workbench-task-cell">
                <WorkflowTaskTiming task={task} includeKeys={['due', 'ended']} showDueRisk={!getWorkflowTaskStatusRiskTags(task, nowMs).some((tag) => tag.key === 'overdue' || tag.key === 'due_soon')} />
              </div>
            ),
          },
          {
            align: 'left',
            title: '状态',
            key: 'status',
            width: '16%',
            render: (_, task) => (
              <div className="erp-workbench-task-cell">
                <Space size={[4, 4]} wrap>
                  {taskBoardStatusTags(task, nowMs, lane.key === 'risk').map((tag) => (
                    <WorkflowTaskStatusTag key={tag.key} color={tag.color} tone={tag.key === 'status' ? task.task_status_key : tag.key}>
                      {tag.label}
                    </WorkflowTaskStatusTag>
                  ))}
                </Space>
              </div>
            ),
          },
          {
            align: 'left',
            title: lane.key === 'exception' ? '阻塞原因' : '说明',
            key: 'reason',
            render: (_, task) => (
              <Text type={task.task_status_key === 'blocked' ? 'danger' : undefined}>
                {getWorkflowTaskReason(task) || '—'}
              </Text>
            ),
          },
          {
            title: '岗位与办理人',
            key: 'responsibility',
            width: 180,
            render: (_, task) => (
              <Space size={[6, 2]} wrap>
                {buildWorkflowTaskResponsibilityItems(task)
                  .slice(0, 2)
                  .map((item) => (
                    <Text
                      key={item.key}
                      type={item.key === 'assignee' ? 'secondary' : undefined}
                    >
                      {item.value}
                    </Text>
                  ))}
              </Space>
            ),
          },
        ]}
        onChange={(_page, _filters, sorter) => onSort(readWorkflowTaskTimeSort(sorter))}
        onRow={(task) => ({
          'data-task-id': task.id,
          'data-task-code': task.task_code,
          'data-task-group': task.task_group,
          onClick: (event) => openTaskTableRow(event, task, onOpenTask),
        })}
        pagination={false}
        locale={{
          emptyText: (
            <Empty
              description={
                emptyText || (lane.key === 'all'
                  ? '当前范围暂无匹配任务'
                  : '当前分类暂无匹配任务')
              }
            />
          ),
        }}
      />
    </section>
  )
}
