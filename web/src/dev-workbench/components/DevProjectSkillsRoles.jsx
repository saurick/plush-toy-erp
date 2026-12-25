import React, { useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { Alert, Button } from 'antd'
import {
  ArrowDownOutlined, AuditOutlined, CheckOutlined, CodeOutlined, CommentOutlined, SwapOutlined,
} from '@ant-design/icons'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { DevPageRefresh } from './DevPageHeader.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import { WorkbenchSection, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import { CHAT_EFFORTS, ROLE_LEADS } from '../config/devProjectSkillsRoles.mjs'
import '../styles/dev-project-skills-roles.css'

const leadOptions = [
  { value: '', label: '全部' },
  ...ROLE_LEADS.map((value) => ({ value, label: value === '联合' ? value : `${value} 主导` })),
]
const leadIcons = {
  ChatGPT: <CommentOutlined />,
  Codex: <CodeOutlined />,
  Gemini: <AuditOutlined />,
  联合: <SwapOutlined />,
}
const routeLeads = {
  'Gemini 起手': 'Gemini',
  'Codex 起手': 'Codex',
}

function EntryRoutes({ routes, activeLead, onSelectLead }) {
  return (
    <div className="erp-dev-skills-roles__routes">
      {routes.map((route) => {
        const targetLead = routeLeads[route.entry]
        const active = Boolean(targetLead && activeLead === targetLead)
        return (
          <article
            key={route.entry}
            className="erp-dev-skills-roles__route"
            data-lead={targetLead}
            data-active={active}
          >
            <header className="erp-dev-skills-roles__route-head">
              <span className="erp-dev-skills-roles__lead" data-lead={targetLead}>
                {leadIcons[targetLead]}
                {route.entry}
              </span>
              {targetLead && (
                <button
                  type="button"
                  className="erp-dev-skills-roles__route-filter"
                  aria-pressed={active}
                  onClick={() => onSelectLead(active ? '' : targetLead)}
                >
                  {active ? '显示全部任务' : `只看 ${targetLead} 主导`}
                </button>
              )}
            </header>
            <p className="erp-dev-skills-roles__route-scope">{route.scope}</p>
            <dl className="erp-dev-skills-roles__route-flow">
              <div><dt>规划与锁范围</dt><dd>{route.planning}</dd></div>
              <div><dt>落地与测试</dt><dd>{route.delivery}</dd></div>
              <div><dt>审查与放行</dt><dd>{route.review}</dd></div>
              <div data-tone="boundary"><dt>禁止越界</dt><dd>{route.boundary}</dd></div>
            </dl>
          </article>
        )
      })}
    </div>
  )
}

function handOffActors(lead) {
  if (lead === '联合') return { starter: '负责人', closer: '负责人' }
  if (lead === 'Gemini') return { starter: 'Gemini', closer: 'Gemini' }
  if (lead === 'ChatGPT') return { starter: 'Codex（或负责人）', closer: 'Codex' }
  return { starter: 'Codex', closer: 'Codex' }
}

function orderedMembers(task) {
  const members = [
    { role: 'ChatGPT', text: task.chat },
    { role: 'Codex', text: task.codex },
    { role: 'Gemini', text: task.gemini },
  ]
  if (task.lead === '联合') return members
  const lead = members.find((item) => item.role === task.lead)
  return lead ? [lead, ...members.filter((item) => item.role !== task.lead)] : members
}

function HandOff({ task, model }) {
  const joint = task.lead === '联合'
  const local = task.effort === '按需'
  const { starter, closer } = handOffActors(task.lead)
  const members = orderedMembers(task)
  return (
    <div className="erp-dev-skills-roles__detail">
      <div className="erp-dev-skills-roles__summary">
        <h3>{task.name}</h3>
        <span>{joint ? '三方联合判断' : `${task.lead} 主导`}</span>
        <span>{local ? '本地协作 · 网页按需' : `${model} · ${task.effort}`}</span>
      </div>
      <div className="erp-dev-skills-roles__steps">
        <div><b>{starter} · 起点</b>{task.start}</div>
        <ArrowDownOutlined aria-hidden="true" />
        <div>
          <b>{joint ? '三方独立判断' : `${task.lead} 主导 · 协作分工`}</b>
          <ul className="erp-dev-skills-roles__members">
            {members.map(({ role, text }) => (
              <li key={role}><span>{role}</span>{text}</li>
            ))}
          </ul>
        </div>
        <ArrowDownOutlined aria-hidden="true" />
        <div><b>{closer} · 收尾</b>{task.end}</div>
      </div>
      <dl>
        <dt>交付依据</dt><dd>{task.evidence}</dd>
        <dt>遇到阻碍</dt><dd>{task.recovery}</dd>
      </dl>
    </div>
  )
}

function Effort({ value }) {
  const rank = CHAT_EFFORTS.indexOf(value)
  if (rank < 0) return value
  return (
    <span className="erp-dev-skills-roles__effort">
      <span aria-hidden="true">
        {CHAT_EFFORTS.map((level, index) => <i key={level} data-active={index <= rank} />)}
      </span>
      {value}
    </span>
  )
}

function taskModel(task, model) {
  return task.effort === '按需' ? '' : model
}

function RoleTable({ tasks, model, selected, onSelect, selectedTrigger }) {
  return (
    <table className="erp-dev-skills-roles__table" data-table-lines="appearance" aria-label="按任务对照协作分工">
      <thead>
        <tr>
          <th>任务场景</th>
          <th>主导方</th>
          <th>ChatGPT 负责</th>
          <th>网页模型与档位</th>
          <th>Codex 负责</th>
          <th>Gemini 负责</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((task) => {
          const current = selected === task.name
          const webModel = taskModel(task, model)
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
              <th scope="row">
                {current && <CheckOutlined aria-hidden="true" />}
                {task.name}
              </th>
              <td><span className="erp-dev-skills-roles__lead" data-lead={task.lead}>{leadIcons[task.lead]}{task.lead}</span></td>
              <td data-owner="ChatGPT">{task.chat}</td>
              <td>
                <div className="erp-dev-skills-roles__model">
                  {webModel && <span>{webModel}</span>}
                  <Effort value={task.effort} />
                </div>
              </td>
              <td data-owner="Codex">{task.codex}</td>
              <td data-owner="Gemini">{task.gemini}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function DevProjectSkillsRoles({ roles, params, updateQuery, onReload, loading }) {
  const tools = useOutletContext()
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
        action={<Button onClick={onReload}>重新读取</Button>}
      />
    )
  }
  const lead = params.get('lead') || ''
  const keyword = params.get('q') || ''
  const terms = keyword.toLowerCase().trim().split(/\s+/u)
  const categories = [...new Set(roles.tasks.map((task) => task.category))]
  const tasks = roles.tasks.filter((task) => {
    if (lead && task.lead !== lead) return false
    const text = [
      task.name, task.chat, task.codex, task.gemini, task.effort, task.lead, task.category,
      taskModel(task, roles.model),
    ].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
  const selected = tasks.find((task) => task.name === params.get('task'))
  const settings = (
    <>
      <span>{roles.model}</span>
      {categories.map((category) => (
        <span key={category}>{category} · {roles.tasks.filter((task) => task.category === category).length} 项</span>
      ))}
    </>
  )
  const footer = (
    <div className="erp-dev-skills-roles__rules">
      <span><b>ChatGPT</b> {roles.chatRule}</span>
      <span><b>Codex</b> {roles.codexRule}</span>
      <span><b>Gemini</b> {roles.geminiRule}</span>
      <span>关键取舍由你决定</span>
    </div>
  )
  return (
    <>
      {tools && createPortal(settings, tools)}
      <DevPageRefresh label="重新读取 Skill" loading={loading} onClick={onReload} />
      <WorkbenchSection className="erp-dev-skills-roles__routes-section" title="起手路线对照">
        <EntryRoutes
          routes={roles.entryRoutes}
          activeLead={lead}
          onSelectLead={(value) => updateQuery({ lead: value }, ['task'])}
        />
      </WorkbenchSection>
      <WorkbenchSection title="选档规则">
        <div className="erp-dev-skills-roles__notice">
          <span>{roles.webRule}发送前核实目标、模型和档位。</span>
          <span><b>协作与调用边界</b> {roles.boundaryRule}</span>
        </div>
      </WorkbenchSection>
      <WorkbenchSection
        className="erp-dev-skills-roles"
        title="协作分工"
        description={<span role="status">{tasks.length} 项</span>}
        tools={
          <>
            <FilterChipGroup aria-label="按主导方筛选" options={leadOptions} value={lead} onChange={(value) => updateQuery({ lead: value }, ['task'])} />
            <SearchInput
              className="erp-dev-skills-roles__search"
              aria-label="搜索任务"
              placeholder="搜索任务或模型"
              searchHint="搜索任务、模型、主导方、三方职责或建议档位"
              allowClear
              value={keyword}
              onFilter={(value) => updateQuery({ q: value }, ['task'])}
            />
          </>
        }
        footer={footer}
      >
        {tasks.length ? (
          <RoleTable
            tasks={tasks}
            model={roles.model}
            selected={selected?.name}
            selectedTrigger={selectedTrigger}
            onSelect={(task) => updateQuery({ task })}
          />
        ) : (
          <Empty description="没有匹配的任务">
            <Button onClick={() => updateQuery({}, ['lead', 'q', 'task'])}>清除筛选</Button>
          </Empty>
        )}
      </WorkbenchSection>
      <AppPanel
        title="协作交接"
        closable={{ placement: 'end', 'aria-label': '关闭协作交接' }}
        sidePanel={{ purpose: 'agent-handoff', minOther: 1000 }}
        open={Boolean(selected)}
        destroyOnHidden
        onClose={() => { close(); updateQuery({ task: '' }) }}
        afterOpenChange={afterOpenChange}
      >
        {selected && <HandOff task={selected} model={roles.model} />}
      </AppPanel>
    </>
  )
}
