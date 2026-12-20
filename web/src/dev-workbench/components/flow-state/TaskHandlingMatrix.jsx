import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useDevReadingHistory } from '../useDevReadingHistory.js'
import Table from '@/common/components/table/AppTable'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect'
import {
  WorkbenchFacts,
  WorkbenchSection,
  useWorkbenchDrawerFocus,
} from '../WorkbenchPattern.jsx'
import { WORKFLOW_TASK_COLLABORATION_ACTIONS } from '../../../erp/utils/workflowTaskActionFlow.mjs'
import { workflowTaskActionInput } from '../../../erp/utils/workflowTaskActionContract.mjs'
import { getRoleDisplayName } from '../../../erp/utils/roleKeys.mjs'
import BusinessActionRelations from './BusinessActionRelations.jsx'
import WorkbenchRecordList from '../WorkbenchRecordList.jsx'
import TaskHandlingFilters from './TaskHandlingFilters.jsx'
import TaskHandlingExample, { TASK_HANDLING_EXAMPLES } from './TaskHandlingExample.jsx'

import { PermissionCode, PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { DEV_PAGINATION } from '../../config/devPagination.mjs'
import {
  MOBILE_HANDLING_LABELS,
  TASK_HANDLING_PAGE_SIZE,
  TASK_HANDLING_ROWS,
  readTaskHandlingSearch,
  patchTaskHandlingSearch,
  taskHandlingActions,
} from '../../config/devTaskHandling.mjs'

const INPUT_RULE_ROWS = [
  { key: 'complete', label: '普通任务完成', task: {} },
  { key: 'approval', mode: 'complete', label: '普通审批通过、用料审核通过', task: { required_capability_key: PermissionCode.WORKFLOW_TASK_APPROVE } },
  { key: 'decision', mode: 'complete', label: '收付款、库存调整和生产异常审批通过', task: { required_capability_key: PermissionCode.PRODUCTION_EXCEPTION_APPROVE } },
  { key: 'followup', mode: 'complete', label: '完成协调跟进', task: { task_group: 'business_followup' } },
  { key: 'block', label: '标记任务受阻', task: {} },
  { key: 'reject', label: '退回／驳回', task: {} },
  { key: 'assign', label: '转交任务', task: {} },
  { key: 'resume', label: '解除任务阻塞', task: {} },
  { key: 'urge', label: '催办任务', task: {} },
].map((row) => ({ ...row, input: workflowTaskActionInput(row.task, row.mode || row.key) }))

const exampleRows = TASK_HANDLING_ROWS.filter(({ key }) => Object.hasOwn(TASK_HANDLING_EXAMPLES, key))
const exampleButtonId = (key) => `dev-task-example-${encodeURIComponent(key)}`

export default function TaskHandlingMatrix({ businessCatalog }) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const [example, setExample] = useState('')
  const [showExamples, setShowExamples] = useState(false)
  const rememberExample = useDevReadingHistory(() => ({ example, showExamples }), (frame) => {
    setExample(frame.example)
    setShowExamples(frame.showExamples)
    if (!frame.example && example) requestAnimationFrame(() => document.getElementById(exampleButtonId(example))?.focus())
  })
  const examplesFocus = useWorkbenchDrawerFocus()
  const [receipts, setReceipts] = useState({})
  const exampleOpener = useRef(null)
  const openExample = (key, trigger) => {
    exampleOpener.current = trigger
    if (showExamples) rememberExample()
    setExample(key)
  }
  const closeExample = () => {
    const target = exampleOpener.current
    setExample('')
    requestAnimationFrame(() => {
      const entry = showExamples ? document.getElementById(exampleButtonId(example)) : target
      if (entry?.isConnected) entry.focus({ preventScroll: true })
    })
  }
  const surface = useRef(null)
  const previousStage = useRef('')
  const listPosition = useRef(null)

  const { role, kind, mobile, stage, action, page, q, examples } = readTaskHandlingSearch(params)
  const rows = TASK_HANDLING_ROWS
  const selected = rows.find((row) => row.key === stage)
  const exampleRow = rows.find((row) => row.key === example)
  const exampleContent = exampleRow && params.get('view') !== 'rules' ? (
    <TaskHandlingExample
      key={example}
      row={exampleRow}
      roleName={getRoleDisplayName(exampleRow.roleKeys.includes(role) ? role : exampleRow.roleKeys[0])}
      receipt={receipts[example]}
      onSave={(receipt) => setReceipts((current) => ({ ...current, [example]: receipt }))}
      onClose={closeExample}
      inline={showExamples}
    />
  ) : null
  const filtered = rows.filter(
    (row) =>
      (!role || row.roleKeys.includes(role)) &&
      (!kind || row.kind === kind) &&
      (!mobile || row.mobile === mobile) &&
      (!examples || TASK_HANDLING_EXAMPLES[row.key]) &&
      (!q || `${row.label} ${row.group} ${row.input} ${row.handoff} ${TASK_HANDLING_EXAMPLES[row.key]?.source || ''}`.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
  )
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / TASK_HANDLING_PAGE_SIZE)))
  const update = (values) => setParams((before) => patchTaskHandlingSearch(before, values), { state })
  const patch = (key, value) =>
    update({
      [key]: value,
      ...(!['stage', 'action'].includes(key) ? { stage: null, page: null } : {}),
      ...(key !== 'action' ? { action: null } : {}),
    })
  const openDetails = (row) => {
    listPosition.current = {
      top: window.scrollY,
      left: surface.current?.querySelector('.ant-table-body, .ant-table-content')?.scrollLeft || 0,
    }
    update({ stage: row.key, action: null })
  }
  useLayoutEffect(() => {
    const previous = previousStage.current
    previousStage.current = stage
    if (stage) {
      surface.current?.querySelector('[data-task-detail]')?.focus()
    } else if (previous) {
      // 等待 ERP 表格根据可视区域挂载固定表头后，再恢复原行的键盘焦点。
      const frame = requestAnimationFrame(() => {
        const opener = Array.from(surface.current?.querySelectorAll('[data-task-entry]') || [])
          .find((button) => button.dataset.taskEntry === previous)
        const position = listPosition.current
        const focusTarget = opener || surface.current
        focusTarget?.focus({ preventScroll: Boolean(position) })
        if (position) {
          const scroller = surface.current?.querySelector('.ant-table-body, .ant-table-content')
          if (scroller) scroller.scrollLeft = position.left
          if (window.scrollY !== position.top) window.scrollTo({ top: position.top })
        }
        listPosition.current = null
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [stage])
  const actions = useMemo(
    () => taskHandlingActions(businessCatalog, stage),
    [businessCatalog, stage]
  )
  const selectedAction =
    actions.find((item) => item.key === action) ||
    (action === undefined ? actions[0] : null)
  const filters = (
    <>
      <TaskHandlingFilters
        values={{ role, kind, mobile, q, examples }}
        onChange={patch}
        examplesAction={(
          <Button
            aria-haspopup="dialog"
            onClick={(event) => {
              examplesFocus.remember(event.currentTarget)
              setShowExamples(true)
            }}
          >
            办理示例（{exampleRows.length} 项）
          </Button>
        )}
        onClear={() => update({
          role: null,
          kind: null,
          mobile: null,
          q: null,
          examples: null,
          page: null,
        })}
      />
      <p className="erp-dev-task-matrix__scope" role="status">
        {filtered.length} / {rows.length} 项{examples ? ' · 仅查看附办理示例的事项' : '办理'} ·
        按本项办理责任筛选；可配置审批列示流程默认岗位，实际以生效配置和任务分派为准。
      </p>
    </>
  )
  const details = selected ? (
    <WorkbenchSection
      title={selected.label}
      description={selected.group}
      data-task-detail
      tabIndex={-1}
      tools={(
        TASK_HANDLING_EXAMPLES[selected.key] ? <Button onClick={(event) => openExample(selected.key, event.currentTarget)}>办理示例</Button> : null
      )}
    >
      <p>
        {selected.scope ||
          (selected.mobile === 'desktop'
            ? '电脑可编制与修改，手机仅查看资料和结果。'
            : '电脑可完成本次办理；手机提供相同规则下的适用操作。')}
      </p>
      <WorkbenchFacts
        aria-label="本项操作分工"
        items={[
          { label: '办理类型', value: selected.kindLabel },
          { label: '电脑 / 手机', value: `${selected.kind === 'automatic' ? '仅查看结果' : '可办理'} / ${MOBILE_HANDLING_LABELS[selected.mobile]}` },
          ...(!selected.processRefs ? [{ label: '办理岗位', value: selected.roleKeys.map((key) => getRoleDisplayName(key)).join('、') || '按任务分派' }] : []),
          ...(selected.operationLabels?.length ? [{ label: '业务办理', value: selected.operationLabels.join(' / ') }] : []),
          { label: '办理条件与输入', value: selected.input },
          { label: '结果与交接', value: selected.handoff },
          { label: '任务协作', value: '按当前任务状态与后端权限显示；不代替本项业务提交。' },
        ]}
      />
      {selected.processRefs ? (
        <WorkbenchFacts
          aria-label="当前任务节点"
          items={[
              {
                label: '办理岗位',
                value:
                  selected.roleKeys
                    .map((key) => getRoleDisplayName(key))
                    .join('、') || '按任务分派',
              },
              {
                label: '所属流程',
                value: [
                  ...new Set(
                    selected.processRefs.map(
                      ({ definition }) => definition.label
                    )
                  ),
                ].join(' / '),
              },
              {
                label: '所需权限',
                value: [
                  ...new Set(
                    selected.processRefs.flatMap(({ node }) => node.permission)
                  ),
                ]
                  .map((key) => PermissionLabel[key] || '对应业务权限')
                  .join('、'),
              },
              {
                label: '下一环节',
                value: [
                  ...new Set(
                    selected.processRefs.flatMap(({ definition, node }) =>
                      definition.edges
                        .filter((edge) => edge.from === node.key)
                        .map(
                          (edge) =>
                            definition.nodes.find(
                              (next) => next.key === edge.to
                            ).label
                        )
                    )
                  ),
                ].join(' / '),
              },
            ]}
        />
      ) : actions.length ? (
        <>
          {actions.length > 1 ? (
            <AppSelect
              label="关联动作"
              aria-label="关联动作"
              placeholder="选择关联动作"
              value={selectedAction?.key}
              virtual={false}
              options={actions.map((item) => ({
                value: item.key,
                label: item.label,
              }))}
              onChange={(value) => patch('action', value ?? '')}
            />
          ) : null}
          {selectedAction ? <BusinessActionRelations actions={[selectedAction]} /> : null}
        </>
      ) : (
        <p>具体责任与完成条件以实际任务为准。</p>
      )}
    </WorkbenchSection>
  ) : null
  return (
    <section ref={surface} tabIndex={-1} className="erp-dev-task-matrix" aria-label="任务清单">
      {details ? <>{filters}{details}</> : <WorkbenchRecordList
        filters={filters}
        scope={JSON.stringify([role, kind, mobile, currentPage, examples, q])}
        recordLabel={(row) => row.label}
        onOpen={openDetails}
        actionLabel="查看办理条件"
        renderActions={(row) => (
          <Button
            disabled={!row || !TASK_HANDLING_EXAMPLES[row.key]}
            onClick={(event) => openExample(row.key, event.currentTarget)}
          >
            {receipts[row?.key] ? '查看模拟回执' : '办理示例'}
          </Button>
        )}
        className="erp-dev-task-catalog"
        rowKey="key"
        dataSource={filtered}
        pagination={{
          ...DEV_PAGINATION,
          current: currentPage,
          pageSize: TASK_HANDLING_PAGE_SIZE,
          hideOnSinglePage: true,
          onChange: (next) => update({ page: next > 1 ? next : null }),
        }}
        tableLayout="fixed"
        scroll={{ x: 1000 }}
        columns={[
          {
            title: '办理事项',
            key: 'stage',
            width: '19%',
            render: (_, row) => (
              <>
                <Button
                  type="link"
                  data-task-entry={row.key}
                  onClick={() => openDetails(row)}
                >
                  {row.label}
                </Button>
                <small className="erp-dev-task-matrix__stage-group">{row.group}</small>
              </>
            ),
          },
          {
            title: '办理岗位',
            key: 'roles',
            width: '9%',
            render: (_, row) => (
              <>
                {row.roleKeys.map((key) => getRoleDisplayName(key)).join('、') || '按任务分派'}
                {row.roleNote ? <small>{row.roleNote}</small> : null}
              </>
            ),
          },
          {
            title: '办理类型',
            dataIndex: 'kindLabel',
            key: 'kind',
            width: 128,
          },
          {
            title: '办理条件与输入',
            dataIndex: 'input',
            key: 'input',
            render: (input, row) => row.operationLabels?.length ? <><strong>{row.operationLabels.join(' / ')}</strong><small>{input}</small></> : input,
          },
          { title: '结果与交接', dataIndex: 'handoff', key: 'handoff' },
          {
            title: '电脑',
            key: 'desktop',
            width: 84,
            render: (_, row) => (
              <Tag>{row.kind === 'automatic' ? '仅查看结果' : '可办理'}</Tag>
            ),
          },
          {
            title: '手机',
            key: 'mobile',
            width: 112,
            render: (_, row) => <Tag>{MOBILE_HANDLING_LABELS[row.mobile]}</Tag>,
          },
        ]}
      />}
      <AppDrawer
        title={showExamples && exampleRow ? '任务办理示例' : '办理示例目录'}
        open={showExamples && params.get('view') !== 'rules'}
        destroyOnHidden
        width="min(780px, 100vw)"
        onClose={() => {
          examplesFocus.close()
          setExample('')
          setShowExamples(false)
        }}
        afterOpenChange={examplesFocus.afterOpenChange}
      >
        {showExamples && exampleContent ? (
          <WorkbenchSection flat>
            {exampleContent}
          </WorkbenchSection>
        ) : (
          <>
            <p>{exampleRows.length} 项模拟办理，适用于练习输入、受阻处理和结果核对。</p>
            <Table
              aria-label="模拟办理目录"
              rowKey="key"
              size="small"
              dataSource={exampleRows}
              pagination={false}
              scroll={{ x: 550 }}
              columns={[
                { title: '办理事项', dataIndex: 'label', key: 'label' },
                { title: '办理岗位', key: 'role', render: (_, row) => row.roleKeys.map((key) => getRoleDisplayName(key)).join('、') },
                { title: '手机支持', key: 'mobile', render: (_, row) => MOBILE_HANDLING_LABELS[row.mobile] },
                {
                  title: '样例操作',
                  key: 'action',
                  render: (_, row) => {
                    const label = receipts[row.key] ? '查看模拟回执' : '打开办理示例'
                    return (
                      <Button id={exampleButtonId(row.key)} type="link" aria-label={`${label} ${row.label}`} onClick={(event) => openExample(row.key, event.currentTarget)}>
                        {label}
                      </Button>
                    )
                  },
                },
              ]}
            />
          </>
        )}
      </AppDrawer>
      {!showExamples ? exampleContent : null}
    </section>
  )
}

export function TaskHandlingRules({ onBrowseTasks }) {
  return (
    <div className="erp-dev-task-rules">
      <WorkbenchSection title="操作分组与显示条件" tools={<Button onClick={onBrowseTasks}>筛选全部办理合同（{TASK_HANDLING_ROWS.length} 项）</Button>}>
        <p>第二步底部将通用任务协作与当前业务办理分开。业务办理使用原编辑器的保存、提交、审批或执行动作；当前对象、状态及权限决定具体按钮。附件作为资料入口保留，复制操作放在页头。</p>
        <dl className="erp-dev-task-rules__collaboration" aria-label="通用任务协作条件">
          {Object.entries(WORKFLOW_TASK_COLLABORATION_ACTIONS).map(([key, item]) => (
            <div key={key}><dt>{item.label}</dt><dd>{item.condition}</dd></div>
          ))}
        </dl>
        <p>审批通过、审批退回、退回工程、实际发货、入库过账等属于本项业务。标记任务受阻只记录协作卡点，解除任务阻塞只恢复任务办理；两者都不能替代业务退回、冲正或过账。</p>
      </WorkbenchSection>
      <WorkbenchSection title="必填与选填">
        <Table
          aria-label="任务处理填写规则"
          rowKey="key"
          pagination={false}
          size="small"
          dataSource={INPUT_RULE_ROWS}
          columns={[
            { title: '处理动作', dataIndex: 'label', key: 'label' },
            { title: '填写要求', key: 'required', render: (_, row) => row.key === 'block' ? '必选一项原因；补充说明选填' : row.key === 'assign' ? '去向与原因必填' : row.input.required ? `${row.input.label}必填` : `${row.input.label}选填` },
          ]}
        />
        <p>选填说明留空时，仍记录实际动作、办理人和时间，回执与处理记录省略空说明行；记录详情显示“未补充说明”。历史必填内容缺失时标为“未记录”，不补造原因。数量、结论等业务必填字段继续由原业务表单校验。</p>
      </WorkbenchSection>
    </div>
  )
}
