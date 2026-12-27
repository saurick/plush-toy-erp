import React, { useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { Alert } from 'antd'
import {
  ArrowDownOutlined, ArrowUpOutlined, CheckOutlined,
} from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { DevPageRefresh } from './DevPageHeader.jsx'
import DevProjectSkillsSubagents from './DevProjectSkillsSubagents.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import { WorkbenchSection, WorkbenchSurface, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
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

function EntryRoutes({ roles, rulesRef, onReturn }) {
  // 两端共用同一行标题，长短不同的规则也能按阶段横向核对。
  const routes = entries.map(({ label }) => roles.entryRoutes.find(({ entry }) => entry === label))
  return (
    <div ref={rulesRef} tabIndex={-1} className="erp-dev-skills-roles__rules">
      <WorkbenchSection
        flat
        title="起手与授权规则"
        aria-label="起手路线对照"
        tools={<ToolbarButton icon={<ArrowUpOutlined aria-hidden="true" />} onClick={onReturn}>返回任务表</ToolbarButton>}
      >
        <table className="erp-dev-tool-table erp-dev-skills-roles__routes" data-table-lines="appearance" aria-label="按阶段对照起手规则">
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
        </table>
        <dl className="erp-dev-skills-roles__notice">
          <dt>单一写入者</dt><dd>{roles.boundaryRule}</dd>
          <dt>跨会话复核</dt>
          <dd>
            交接同版差异、测试回执与实页证据，由接收方独立只读复核。业务节点按
            <DevDocumentReferenceLink path={NODE_RULES_REFERENCE.path} headingId={NODE_RULES_REFERENCE.headingId}>业务节点驱动规范</DevDocumentReferenceLink>
            核对输入、条件、执行、提交与输出。用 CLI Harness <code>{NODE_RULES_REFERENCE.command}</code> 查节点分类、连线规则和业务链。
          </dd>
          <dt>网页选档</dt><dd>{roles.webRule}发送前核实目标、模型、档位和速度。</dd>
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
      <table className="erp-dev-tool-table erp-dev-skills-roles__table" data-table-lines="appearance" aria-label="按任务对照协作分工">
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
      </table>
    </div>
  )
}

export default function DevProjectSkillsRoles({ roles, params, updateQuery, onReload, loading }) {
  const tools = useOutletContext()
  const rulesRef = useRef(null)
  const returnRef = useRef(null)
  const showRules = () => {
    rulesRef.current.scrollIntoView({ block: 'start' })
    rulesRef.current.focus({ preventScroll: true })
  }
  const returnToTasks = () => {
    returnRef.current?.scrollIntoView({ block: 'center' })
    returnRef.current?.focus({ preventScroll: true })
  }
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  // 从深链接或刷新恢复详情时，也要能回到当前任务。
  const selectedTrigger = useCallback((node) => {
    if (node) remember(node)
  }, [remember])
  if (!roles?.model || !roles.tasks?.length || !roles.entryRoutes?.length) {
    return (
      <Alert
        type="error"
        showIcon
        message="Agent 分工暂时无法读取"
        description="请核对协作 Skill 的场景选档、起手路线、分工表和开发服务版本。"
        action={<ToolbarButton onClick={onReload}>重新读取</ToolbarButton>}
      />
    )
  }
  const view = views.find(({ value }) => value === params.get('lead'))?.value || ''
  const columns = roleColumns(view)
  const keyword = params.get('q') || ''
  const categories = [...new Set(roles.tasks.map((task) => task.category))]
  const tasks = filterAgentTasks(roles, view, keyword)
  const selected = tasks.find((task) => task.name === params.get('task'))
  const switchView = (value) => {
    const keep = selected && filterAgentTasks(roles, value, keyword).includes(selected)
    updateQuery({ lead: value }, keep ? [] : ['task'])
  }
  const settings = (
    <>
      <span>网页模型 · {roles.model}</span>
      {categories.map((category) => (
        <span key={category}>{category} · {roles.tasks.filter((task) => task.category === category).length} 项</span>
      ))}
      <ToolbarButton ref={returnRef} icon={<ArrowDownOutlined aria-hidden="true" />} onClick={showRules}>起手与授权规则</ToolbarButton>
    </>
  )
  return (
    <>
      {tools && createPortal(settings, tools)}
      <DevPageRefresh label="重新读取 Skill" loading={loading} onClick={onReload} />
      <WorkbenchSurface className="erp-workbench-stack erp-dev-skills-roles">
        {import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
          ? <DevProjectSkillsSubagents refreshing={loading} /> : null}
        <WorkbenchSection
          flat
          title="协作分工"
          description={<span role="status">{tasks.length} 项 · Codex 与 Gemini（Antigravity）均可统筹全场景，独立完成高保真原型与可视化。</span>}
          tools={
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
          }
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
        <EntryRoutes roles={roles} rulesRef={rulesRef} onReturn={returnToTasks} />
      </WorkbenchSurface>
      <AppPanel
        title="协作交接"
        closable={{ placement: 'end', 'aria-label': '关闭协作交接' }}
        sidePanel={{ purpose: 'agent-handoff', minOther: 1000 }}
        open={Boolean(selected)}
        destroyOnHidden
        onClose={() => { close(); updateQuery({ task: '' }) }}
        afterOpenChange={afterOpenChange}
      >
        {selected && <HandOff view={view} columns={columns} task={selected} model={roles.model} />}
      </AppPanel>
    </>
  )
}
