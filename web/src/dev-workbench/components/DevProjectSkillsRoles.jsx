import React, { Fragment, useState } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { Alert, Button } from 'antd'
import {
  ArrowRightOutlined, CodeOutlined, CommentOutlined, RightOutlined,
  SettingOutlined, SwapOutlined,
} from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import Select from '@/common/components/select/AppSelect'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import { CHAT_EFFORTS, ROLE_LEADS } from '../config/devProjectSkillsRoles.mjs'
import '../styles/dev-project-skills-roles.css'

const leadOptions = [
  { value: '', label: '全部' },
  ...ROLE_LEADS.map((value) => ({ value, label: value === '联合' ? value : `${value} 主导` })),
]
const leadIcons = { ChatGPT: <CommentOutlined />, Codex: <CodeOutlined />, 联合: <SwapOutlined /> }

function HandOff({ task }) {
  const joint = task.lead === '联合'
  const owner = joint ? '负责人' : 'Codex'
  const local = task.effort === '按需'
  const reviewer = task.lead === 'Codex' ? '按需请 ChatGPT' : 'ChatGPT'
  return (
    <div className="erp-dev-skills-roles__detail">
      <strong>协作交接</strong>
      <div className="erp-dev-skills-roles__steps">
        <div><b>{owner}</b>{task.start}</div>
        <ArrowRightOutlined aria-hidden="true" />
        <div>
          {joint ? (
            <><b>ChatGPT 与 Codex 独立判断</b>{task.chat}，{task.codex}</>
          ) : (
            <><b>{local ? 'Codex' : reviewer}</b>{local ? task.codex : task.chat}</>
          )}
        </div>
        <ArrowRightOutlined aria-hidden="true" />
        <div><b>{owner}</b>{task.end}</div>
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

function RoleTable({ tasks, expanded, onExpand }) {
  return (
    <table className="erp-dev-skills-roles__table" data-table-lines="appearance" aria-label="按任务对照协作分工">
      <thead>
        <tr><th>任务场景</th><th>主导方</th><th>ChatGPT 负责</th><th>Chat 建议档</th><th>Codex 负责</th></tr>
      </thead>
      <tbody>
        {tasks.map((task) => {
          const open = task.name === expanded
          return (
            <Fragment key={task.name}>
              <tr
                className="erp-dev-skills-roles__row"
                data-expanded={open}
                onClick={() => onExpand(open ? '' : task.name)}
              >
                <th scope="row">
                  <button type="button" aria-expanded={open}>
                    <RightOutlined rotate={open ? 90 : 0} aria-hidden="true" />
                    {task.name}
                  </button>
                </th>
                <td><span className="erp-dev-skills-roles__lead" data-lead={task.lead}>{leadIcons[task.lead]}{task.lead}</span></td>
                <td data-owner="ChatGPT">{task.chat}</td>
                <td><Effort value={task.effort} /></td>
                <td data-owner="Codex">{task.codex}</td>
              </tr>
              {open ? <tr><td colSpan={5}><HandOff task={task} /></td></tr> : null}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

export default function DevProjectSkillsRoles({ roles, params, updateQuery, onReload }) {
  const tools = useOutletContext()
  const [rulesOpen, setRulesOpen] = useState(false)
  const [preview, setPreview] = useState(false)
  if (!roles?.tasks?.length) {
    return (
      <Alert
        type="error"
        showIcon
        message="Agent 分工暂时无法读取"
        description="请核对协作 Skill 的场景选档、分工表和开发服务版本。"
        action={<Button onClick={onReload}>重新读取</Button>}
      />
    )
  }
  const lead = params.get('lead') || ''
  const keyword = params.get('q') || ''
  const expanded = params.get('task')
  const terms = keyword.toLowerCase().trim().split(/\s+/u)
  const tasks = roles.tasks.filter((task) => {
    if (lead && task.lead !== lead) return false
    const text = [task.name, task.chat, task.codex, task.effort, task.lead].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
  const modelLabel = preview ? '新版模型（模拟）' : roles.model
  const settings = (
    <>
      <span>{modelLabel}</span>
      <Button size="small" icon={<SettingOutlined />} aria-expanded={rulesOpen} onClick={() => setRulesOpen(!rulesOpen)}>
        版本与规则
      </Button>
    </>
  )
  const footer = (
    <div className="erp-dev-skills-roles__rules">
      <span><b>ChatGPT</b> {roles.chatRule}</span>
      <span><b>Codex</b> {roles.codexRule}</span>
      <span>关键取舍由你决定</span>
    </div>
  )
  return (
    <>
      {tools && createPortal(settings, tools)}
      {rulesOpen ? (
        <WorkbenchSection
          title="版本预演"
          actions={
            <Select
              aria-label="协作模型预演"
              allowClear={false} // 不可清空：保留基准或模拟版本。
              showSearch={false}
              value={preview ? 'preview' : 'base'}
              options={[{ value: 'base', label: roles.model }, { value: 'preview', label: '新版模型（模拟）' }]}
              onChange={(next) => setPreview(next === 'preview')}
            />
          }
        >
          <div role="status">
            {preview ? `${roles.model} → ${modelLabel}，仅在当前页面预演。` : ''}
            {roles.tasks.length} 个场景共用版本基准。更新时在协作 Skill 的「场景选档」和「Agent 分工」维护，刷新后核对。
          </div>
          <div>{roles.webRule}发送前核实目标、模型和档位。</div>
        </WorkbenchSection>
      ) : null}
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
              placeholder="搜索任务"
              searchHint="搜索任务、主导方、职责或建议档位"
              allowClear
              value={keyword}
              onFilter={(value) => updateQuery({ q: value }, ['task'])}
            />
          </>
        }
        footer={footer}
      >
        {tasks.length ? (
          <RoleTable tasks={tasks} expanded={expanded} onExpand={(task) => updateQuery({ task })} />
        ) : (
          <Empty description="没有匹配的任务">
            <Button onClick={() => updateQuery({}, ['lead', 'q', 'task'])}>清除筛选</Button>
          </Empty>
        )}
      </WorkbenchSection>
    </>
  )
}
