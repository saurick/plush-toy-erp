import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Tag } from 'antd'
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Table from '@/common/components/table/AppTable'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import {
  WorkbenchToolbar,
  WorkbenchFacts,
  WorkbenchSection,
  WorkbenchSurface,
} from '../WorkbenchPattern.jsx'
import { WORKFLOW_TASK_COLLABORATION_ACTIONS } from '../../../erp/utils/workflowTaskActionFlow.mjs'
import { workflowTaskActionInput } from '../../../erp/utils/workflowTaskActionContract.mjs'
import { getRoleDisplayName } from '../../../erp/utils/roleKeys.mjs'
import BusinessActionRelations from './BusinessActionRelations.jsx'
import { buildTaskResponsibilityView } from '../../config/devRoleResponsibilities.mjs'
import DevTaskNav from '../DevTaskNav.jsx'
import WorkbenchRecordList from '../WorkbenchRecordList.jsx'
import { TaskConservationChart, TaskConservationControls } from './BusinessFormulaCharts.jsx'
import FormulaRefBadge from '../FormulaRefBadge.jsx'
import TaskHandlingFilters from './TaskHandlingFilters.jsx'
import TaskHandlingExample, { TASK_HANDLING_EXAMPLES } from './TaskHandlingExample.jsx'

import { PermissionCode, PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { createBusinessTablePagination } from '@/common/utils/pagination.mjs'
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

const roleLabel = (row) => row.roleKeys.map((key) => getRoleDisplayName(key)).join('、') || '按任务分派'
const responsibilityCount = buildTaskResponsibilityView('all', 'all').total
export default function TaskHandlingMatrix({ businessCatalog }) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const [sampleKey, setSampleKey] = useState('')
  const [receipts, setReceipts] = useState({})
  const { role, kind, mobile, stage, action, page, q, examples } = readTaskHandlingSearch(params)
  const rows = TASK_HANDLING_ROWS
  const filtered = rows.filter(
    (row) =>
      (!role || row.roleKeys.includes(role)) &&
      (!kind || row.kind === kind) &&
      (!mobile || row.mobile === mobile) &&
      (!examples || TASK_HANDLING_EXAMPLES[row.key]) &&
      (!q || `${row.label} ${row.group} ${row.input} ${row.handoff} ${TASK_HANDLING_EXAMPLES[row.key]?.source || ''}`.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
  )
  const pageSize = Number(params.get('pageSize') || TASK_HANDLING_PAGE_SIZE)
  const selectedIndex = filtered.findIndex((row) => row.key === stage)
  const selected = filtered[selectedIndex]
  // 深链及清空筛选后，左栏跟随当前事项所在页。
  const currentPage = selected
    ? Math.floor(selectedIndex / pageSize) + 1
    : Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const update = (values) => setParams((before) => patchTaskHandlingSearch(before, values), { state, preventScrollReset: true })
  const patch = (key, value) =>
    update(key === 'action' ? { action: value } : { [key]: value, stage: null, action: null, page: null })
  const selectStage = (key) => {
    setSampleKey('')
    if (key !== stage) update({ stage: key, action: null, page: currentPage > 1 ? currentPage : null })
  }
  const surface = useRef(null)
  const navigation = useNavigationType()
  const previousStage = useRef(stage)
  useLayoutEffect(() => {
    const previous = previousStage.current
    previousStage.current = stage
    // 经规则页或多条详情后退时，面板的最近入口可能已变为页签。
    if (navigation !== 'POP' || stage || !previous) return
    const frame = requestAnimationFrame(() => {
      const entries = surface.current?.querySelectorAll('[data-task-entry]') ?? []
      const row = Array.from(entries).find((entry) => entry.dataset.taskEntry === previous)
      row?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [stage, navigation])
  const actions = useMemo(
    () => taskHandlingActions(businessCatalog, stage),
    [businessCatalog, stage]
  )
  const filters = (
    <TaskHandlingFilters
      values={{ role, kind, mobile, q, examples }}
      onChange={patch}
      summary={(
        <div className="erp-dev-task-matrix__scope">
          <span role="status">{filtered.length} / {rows.length} 项</span>
          <SupplementalHelp
            toolbar
            label="办理入口统计"
            content={(
              <>
                {rows.length} 项办理入口含分阶段办理项。岗位职责矩阵列出有默认岗位的 {responsibilityCount} 项，另 {rows.length - responsibilityCount} 项按任务分派。
                {examples && '仅查看附办理示例的事项。'}按本项办理责任筛选，审批岗位以生效配置和任务分派为准。
              </>
            )}
          />
        </div>
      )}
      examplesAction={(
        <ToolbarButton
          aria-pressed={examples}
          type={examples ? 'primary' : 'default'}
          onClick={() => patch('examples', examples ? null : '1')}
        >
          含交互示例
        </ToolbarButton>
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
  )
  const details = selected ? (
    <WorkbenchSection flat data-task-detail aria-label={selected.label}>
      {selected.scope && <p>{selected.scope}</p>}
      <WorkbenchFacts
        className="erp-workbench-record-context"
        layout="rows"
        aria-label="本项操作分工"
        items={[
          { label: '所属分组', value: selected.group },
          { label: '办理类型', value: selected.kindLabel },
          { label: '电脑 / 手机', value: `${selected.kind === 'automatic' ? '仅查看结果' : '可办理'} / ${MOBILE_HANDLING_LABELS[selected.mobile]}` },
          { label: '办理岗位', value: roleLabel(selected) },
          ...(selected.roleNote ? [{ label: '岗位范围', value: selected.roleNote }] : []),
          ...(selected.operationLabels?.length ? [{ label: '业务办理', value: selected.operationLabels.join(' / ') }] : []),
          { label: '办理条件与输入', value: selected.input },
          { label: '结果与交接', value: selected.handoff },
        ]}
      />
      {selected.processRefs ? (
        <WorkbenchFacts
          layout="rows"
          aria-label="当前任务节点"
          items={[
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
        <BusinessActionRelations
          actions={actions}
          selectedKey={action}
          onSelect={(value) => patch('action', value ?? '')}
          allowClear
          listedRoles={roleLabel(selected)}
        />
      ) : selected.actionPermissions?.length ? (
        <WorkbenchFacts
          layout="rows"
          items={[{ label: '关联权限', value: selected.actionPermissions.map((key) => PermissionLabel[key]).join('、') }]}
        />
      ) : (
        <p>未登记固定的办理权限，请在具体任务中核对分派和可用操作。</p>
      )}
    </WorkbenchSection>
  ) : null
  return (
    <section ref={surface} className="erp-dev-task-matrix" aria-label="任务清单">
      <WorkbenchRecordList
        aria-label="岗位办理事项清单"
        filters={filters}
        selectedKey={selected?.key}
        onOpen={(row) => selectStage(row.key)}
        onRow={(row) => ({
          'data-task-entry': row.key,
          'aria-expanded': row === selected,
        })}
        actionLabel="查看办理条件"
        className="erp-dev-task-catalog"
        rowKey="key"
        dataSource={filtered}
        pagination={createBusinessTablePagination({
          pagination: { current: currentPage, pageSize },
          total: filtered.length,
          onChange: (next, size) => update({
            stage: null,
            action: null,
            page: next > 1 ? next : null,
            pageSize: size === TASK_HANDLING_PAGE_SIZE ? null : size,
          }),
        })}
        tableLayout="fixed"
        scroll={{ x: 1000 }}
        columns={[
          {
            title: '办理事项',
            key: 'stage',
            width: '19%',
            render: (_, row) => (
              <>
                {row.label}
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
                {roleLabel(row)}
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
      />
      <AppPanel
        key={stage}
        open={Boolean(selected) && !params.has('view')}
        title={selected?.label}
        sidePanel={{ purpose: 'task-conditions' }}
        closable={{ placement: 'end', 'aria-label': '关闭办理条件' }}
        onClose={() => selectStage(null)}
        destroyOnHidden
      >
        {selected && TASK_HANDLING_EXAMPLES[selected.key] ? (
          <>
            <SlidingTabList
              aria-label="事项详情"
              value={sampleKey === selected.key ? 'sample' : 'contract'}
              options={[{ value: 'contract', label: '分工契约' }, { value: 'sample', label: '交互示例' }]}
              onChange={(key) => setSampleKey(key === 'sample' ? selected.key : '')}
            />
            <div hidden={sampleKey === selected.key}>{details}</div>
            <div hidden={sampleKey !== selected.key}>
              <TaskHandlingExample
                key={selected.key}
                row={selected}
                roleName={getRoleDisplayName(selected.roleKeys.includes(role) ? role : selected.roleKeys[0])}
                receipt={receipts[selected.key]}
                onSave={(receipt) => setReceipts((current) => ({ ...current, [selected.key]: receipt }))}
              />
            </div>
          </>
        ) : details}
      </AppPanel>
    </section>
  )
}

const ruleViews = [
  { value: 'counts', label: '任务数量守恒' },
  { value: 'inputs', label: '协作与填写要求' },
]

export function TaskHandlingRules() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  // 一级页签与清单筛选沿用当前历史状态，刷新后仍可接续查阅，独立入口从守恒规则开始。
  const view = state?.taskRulesView === 'inputs' ? 'inputs' : 'counts'
  const setView = (next) => setParams(params, {
    replace: true,
    state: { ...state, taskRulesView: next },
    preventScrollReset: true,
  })
  const [index, setIndex] = useState(0)
  return (
    <div className="erp-dev-task-rules">
      <WorkbenchToolbar
        surface
        aria-label="通用办理规则操作"
        view={(
          <DevTaskNav
            boxed
            ariaLabel="通用办理规则内容"
            idPrefix="task-rules"
            items={ruleViews}
            value={view}
            onChange={setView}
          />
        )}
      >
        {view === 'counts' && <TaskConservationControls index={index} setIndex={setIndex} />}
      </WorkbenchToolbar>
      <WorkbenchSurface
        role="tabpanel"
        id={`task-rules-panel-${view}`}
        aria-labelledby={`task-rules-tab-${view}`}
        className="erp-workbench-stack"
      >
        {view === 'counts' ? (
          <WorkbenchSection
            flat
            title="岗位任务数量守恒与协同边界"
            tools={<FormulaRefBadge label="守恒公式" codes={['W01', 'W02', 'W03', 'W04']} />}
          >
            <TaskConservationChart index={index} />
            <p>五态互斥，任何负数或不守恒响应均失败关闭。任务完成不能替代事实过账。</p>
          </WorkbenchSection>
        ) : (
          <>
            <WorkbenchSection flat title="操作分组与显示条件">
              <p>任务办理、任务资料、同单关联和处理记录平级展示。办理结果置顶，独立任务没有关联链时省略同单关联。底部分开通用任务协作和业务办理。业务办理使用原编辑器的保存、提交、审批或执行动作；当前对象、状态及权限决定具体按钮。附件作为资料入口保留，复制操作放在页头。</p>
              <dl className="erp-dev-task-rules__collaboration" aria-label="通用任务协作条件">
                {Object.entries(WORKFLOW_TASK_COLLABORATION_ACTIONS).map(([key, item]) => (
                  <div key={key}><dt>{item.label}</dt><dd>{item.condition}</dd></div>
                ))}
              </dl>
              <p>审批通过、审批退回、退回工程、实际发货、入库过账等属于本项业务。标记任务受阻只记录协作卡点，解除任务阻塞只恢复任务办理；两者都不能替代业务退回、冲正或过账。</p>
            </WorkbenchSection>
            <WorkbenchSection flat title="必填与选填">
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
          </>
        )}
      </WorkbenchSurface>
    </div>
  )
}
