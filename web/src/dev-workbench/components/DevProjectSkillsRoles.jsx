import React, { useCallback, useState } from 'react'
import { CheckOutlined } from '@ant-design/icons'
import { ReadingSwitch } from './WorkbenchReadingViews.jsx'
import DevProjectSkillsState from './DevProjectSkillsState.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { DevPageRefresh } from './DevPageHeader.jsx'
import DevProjectSkillsRoleFlow from './DevProjectSkillsRoleFlow.jsx'
import DevProjectSkillsSubagents from './DevProjectSkillsSubagents.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import { DevDocumentReferenceLink } from './DevReadingNavigation.jsx'
import { CHAT_EFFORTS, NODE_RULES_REFERENCE, filterAgentTasks, roleColumns } from '../config/devProjectSkillsRoles.mjs'
import '../styles/dev-project-skills-roles.css'

const entries = [
  { value: 'Codex', label: 'Codex 起手' },
  { value: 'Gemini', label: 'Gemini 起手' },
]
const views = [
  { value: '', label: '双端对照' },
  ...entries,
  { value: '联合', label: '联合裁定' },
]
const columnLabels = {
  codex: 'Codex 起手',
  gemini: 'Gemini 起手',
  chat: '网页 ChatGPT',
  effort: '网页协作（仅 Codex）',
  evidence: '交付依据',
  end: '收尾',
}

const stages = [
  ['scope', '统筹方式'],
  ['planning', '规划与授权'],
  ['delivery', '实施与测试'],
  ['review', '审查与放行'],
  ['boundary', '调用限制'],
]

function EntryRoutes({ roles }) {
  // 两端共用同一行标题，长短不同的规则也能按阶段横向核对。
  const routes = entries.map(({ label }) => roles.entryRoutes.find(({ entry }) => entry === label))
  return (
    <div className="erp-dev-skills-roles__rules">
      <WorkbenchSection
        flat
        title="起手与授权规则"
        aria-label="起手路线对照"
      >
        <AppReadTable className="erp-dev-tool-table erp-dev-skills-roles__routes" aria-label="按阶段对照起手规则">
          <thead>
            <tr>
              <th>核对项</th>
              {routes.map(({ entry }) => <th key={entry}>{entry}</th>)}
            </tr>
          </thead>
          <tbody>
            {stages.map(([key, title]) => (
              <tr key={key}>
                <th scope="row">{title}</th>
                {routes.map((route) => <td key={route.entry} data-owner={route.entry}>{route[key]}</td>)}
              </tr>
            ))}
          </tbody>
        </AppReadTable>
        <dl className="erp-dev-skills-roles__notice">
          <dt>Codex 模型</dt><dd>{roles.codexRule}</dd>
          <dt>Gemini 模型</dt><dd>{roles.geminiRule}</dd>
          <dt>调用边界</dt><dd>{roles.boundaryRule}</dd>
          <dt>跨会话复核</dt>
          <dd>
            同版差异、回执与实页由接收方独立复核。按
            <DevDocumentReferenceLink path={NODE_RULES_REFERENCE.path} headingId={NODE_RULES_REFERENCE.headingId}>业务节点驱动规范</DevDocumentReferenceLink>
            核对节点，用 <code>{NODE_RULES_REFERENCE.command}</code> 查分类、连线与业务链。
          </dd>
          <dt>网页选档（仅 Codex）</dt><dd>默认使用 {roles.model} {roles.defaultEffort}。{roles.webRule}发送前核实目标、模型、档位和速度。</dd>
          <dt>联合裁定</dt><dd>{roles.jointRule}</dd>
        </dl>
      </WorkbenchSection>
    </div>
  )
}

function HandOff({ task, model, view, columns }) {
  const joint = task.decision === '联合'
  const actor = joint ? '负责人' : view
  const members = columns.filter((key) => ['codex', 'gemini', 'chat'].includes(key))
  return (
    <div className="erp-dev-skills-roles__detail">
      <div className="erp-dev-skills-roles__summary">
        <h3>{task.name}</h3>
        <span>{joint ? '负责人按需征询 · 联合裁定' : view ? `${view} 起手` : '双端对照'}</span>
        {view === 'Gemini' ? '网页协作须转 Codex 会话' : <WebEffort task={task} model={model} summary />}
      </div>
      <dl>
        <dt>{actor && `${actor} · `}起点</dt><dd>{task.start}</dd>
      </dl>
      <section className="erp-dev-skills-roles__members">
        <h4>{joint ? '独立核查 · 负责人汇总' : '协作分工'}</h4>
        <dl>
          {members.map((key) => (
            <React.Fragment key={key}>
              <dt>{columnLabels[key]}</dt>
              <dd>{task[key]}</dd>
            </React.Fragment>
          ))}
        </dl>
      </section>
      <dl>
        <dt>{actor && `${actor} · `}收尾</dt><dd>{task.end}</dd>
        <dt>交付依据</dt><dd>{task.evidence}</dd>
        <dt>遇到阻碍</dt><dd>{task.recovery}</dd>
      </dl>
    </div>
  )
}

function WebEffort({ task, model, summary = false }) {
  const rank = CHAT_EFFORTS.indexOf(task.effort)
  if (rank < 0) {
    const label = task.effort === '不介入' ? '本地完成 · 网页不介入' : '本地主力 · 网页按需介入'
    return <span className="erp-dev-skills-roles__local">{summary ? label : task.effort}</span>
  }
  return (
    <span className="erp-dev-skills-roles__model">
      {summary ? `${model} · ${task.effort}` : task.effort}
      <span className="erp-dev-skills-roles__signal" aria-hidden="true">
        {CHAT_EFFORTS.map((level, index) => <i key={level} data-active={index <= rank} />)}
      </span>
    </span>
  )
}

function RoleTable({ tasks, columns, selected, onSelect, selectedTrigger }) {
  // 网页职责与起点在交接详情读全，仍参与当前视图的检索。
  const visible = columns.filter((key) => key !== 'chat' && key !== 'start')
  return (
    <div className="erp-dev-tool-table-wrap">
      <AppReadTable className="erp-dev-tool-table erp-dev-skills-roles__table" aria-label="按任务对照协作分工">
        <thead>
          <tr>
            <th>任务场景</th>
            {visible.map((key) => <th key={key} data-field={key}>{columnLabels[key]}</th>)}
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const current = selected === task.name
            return (
              <tr
                key={task.name}
                className="erp-dev-skills-roles__row"
                data-selected={current}
                ref={current ? selectedTrigger : undefined}
                aria-expanded={current}
                aria-current={current || undefined}
                {...recordRowAction(() => { if (!current) onSelect(task.name) })}
              >
                <th scope="row" aria-label={task.name} aria-description={task.category}>
                  {current && <CheckOutlined aria-hidden="true" />}
                  {task.name}
                  <span className="erp-dev-skills-roles__category">
                    {task.category}{task.decision === '联合' && ' · 联合裁定'}
                  </span>
                </th>
                {visible.map((key) => (
                  <td key={key} data-owner={columnLabels[key]}>
                    {key === 'effort' ? <WebEffort task={task} /> : task[key]}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </AppReadTable>
    </div>
  )
}

export default function DevProjectSkillsRoles({ roles, params, updateQuery, onReload, loading, health }) {
  const [reading, setReading] = useState('tasks')
  const showTasks = reading === 'tasks'
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  // 从深链接或刷新恢复详情时，也要能回到当前任务。
  const selectedTrigger = useCallback((node) => {
    if (node) remember(node)
  }, [remember])
  if (!roles?.model || !roles.tasks?.length || !roles.entryRoutes?.length) {
    return (
      <DevProjectSkillsState
        title="Agent 分工暂时无法读取"
        description="请核对协作 Skill 的场景选档、起手路线、分工表和开发服务版本。"
        onReload={onReload}
      />
    )
  }
  const { value: view } = views.find(({ value }) => value === params.get('lead')) ?? views[0]
  const columns = roleColumns(view)
  const keyword = params.get('q') || ''
  const tasks = filterAgentTasks(roles, view, keyword)
  const selected = tasks.find((task) => task.name === params.get('task'))
  const switchView = (value) => {
    const keep = selected && filterAgentTasks(roles, value, keyword).includes(selected)
    updateQuery({ lead: value }, keep ? [] : ['task'])
  }
  return (
    <>
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar
          view={
            <ReadingSwitch
              label="分工查阅方式"
              value={reading}
              onChange={setReading}
              options={[
                { value: 'tasks', label: '协作分工' },
                { value: 'flow', label: '协作流程' },
                { value: 'rules', label: '起手与授权规则' },
              ]}
            />
          }
          tools={showTasks && view !== 'Gemini' && (
            <span className="erp-dev-skills-roles__tools">网页默认 · {roles.model} {roles.defaultEffort}</span>
          )}
          actions={
            <>
              {health}
              <DevPageRefresh local label="重新读取 Skill" loading={loading} onClick={onReload} />
            </>
          }
        >
          {showTasks && (
            <>
              <FilterChipGroup aria-label="选择分工视图" options={views} value={view} onChange={switchView} />
              <SearchInput
                className="erp-dev-skills-roles__search"
                aria-label="搜索任务"
                placeholder={view === 'Gemini' ? '搜索任务或分工' : '搜索任务或模型'}
                searchHint={view === 'Gemini' ? '搜索任务、类别和本地分工' : '完整档位、按需、不介入精确匹配，可用空格组合任务或类别'}
                allowClear
                value={keyword}
                onFilter={(value) => updateQuery({ q: value }, ['task'])}
              />
            </>
          )}
        </WorkbenchToolbar>
        {import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
          ? <DevProjectSkillsSubagents refreshing={loading} /> : null}
      </WorkbenchSurface>
      <WorkbenchSurface className="erp-workbench-stack erp-dev-skills-roles">
        {reading === 'rules' && <EntryRoutes roles={roles} />}
        {reading === 'flow' && <DevProjectSkillsRoleFlow />}
        {showTasks && (
          <WorkbenchSection
            flat
            title="协作分工"
            description={<span role="status">{tasks.length} 项 · 点选行查看交接与验收依据</span>}
          >
            {tasks.length ? (
              <RoleTable
                tasks={tasks}
                columns={columns}
                selected={selected?.name}
                selectedTrigger={selectedTrigger}
                onSelect={(task) => updateQuery({ task })}
              />
          ) : (
            <Empty description="没有匹配的任务">
              <ToolbarButton onClick={() => updateQuery({}, ['lead', 'q', 'task'])}>清除筛选</ToolbarButton>
            </Empty>
          )}
          </WorkbenchSection>
        )}
      </WorkbenchSurface>
      <AppPanel
        title="协作交接"
        closable={{ placement: 'end', 'aria-label': '关闭协作交接' }}
        sidePanel={{ purpose: 'agent-handoff', minOther: 1000 }}
        open={reading === 'tasks' && Boolean(selected)}
        destroyOnHidden
        onClose={() => { close(); updateQuery({ task: '' }) }}
        afterOpenChange={afterOpenChange}
      >
        {selected && <HandOff view={view} columns={columns} task={selected} model={roles.model} />}
      </AppPanel>
    </>
  )
}
