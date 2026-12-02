import { useState } from 'react'
import { Button, Space } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { downloadCSVRows } from '../../erp/utils/csvExport.mjs'
import { TASK_HANDLING_ROWS } from '../config/devTaskHandling.mjs'
import { DEV_TASK_HANDLING_ROUTE } from '../config/devRoutes.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection } from './WorkbenchPattern.jsx'

const GROUPS = [...new Set(TASK_HANDLING_ROWS.filter(({ roleKeys }) => roleKeys.length).map(({ group }) => group))]
const GROUP_OPTIONS = GROUPS.map((value) => ({ value, label: value }))

export default function DevTaskResponsibilityMatrix({
  role, selectedRole, group, actionKey, roleOptions, onGroup, onCell, onEvidence,
}) {
  const [filter, setFilter] = useState('')
  const scope = GROUPS.includes(group) ? group : TASK_HANDLING_ROWS.find(({ roleKeys }) => roleKeys.includes(role))?.group || GROUPS[0]
  const actions = TASK_HANDLING_ROWS.filter(({ group: name, roleKeys }) => name === scope && roleKeys.length)
  const roles = [...new Set(actions.flatMap(({ roleKeys }) => roleKeys))]
  const displayedRoles = roles.includes(filter) ? roles.filter((key) => key === filter) : roles
  const action = actions.find(({ key, roleKeys }) => key === actionKey && roleKeys.includes(selectedRole))
  const known = roleOptions.some(({ value }) => value === selectedRole)
  return (
    <WorkbenchSection
      flat
      title="岗位办理责任矩阵"
      description="按登记流程查看岗位分工。点击格子核对办理要求与权限依据。"
      tools={(
        <Space wrap>
          <AppSelect label="办理事项范围" aria-label="办理事项范围" options={GROUP_OPTIONS} value={scope} onChange={onGroup} />
          <AppSelect
            label="矩阵岗位"
            aria-label="矩阵岗位"
            placeholder="全部岗位"
            options={roles.map((key) => ({ value: key, label: getRoleDisplayName(key) }))}
            value={roles.includes(filter) ? filter : undefined}
            onChange={(key) => setFilter(key || '')}
          />
          <Button onClick={() => downloadCSVRows({
            filename: `岗位办理责任矩阵-${scope}.csv`,
            rows: [
              ['岗位', ...actions.map(({ label }) => label)],
              ...displayedRoles.map((key) => [getRoleDisplayName(key), ...actions.map(({ roleKeys }) => roleKeys.includes(key) ? '登记办理' : '')]),
            ],
          })}
          >导出矩阵
          </Button>
        </Space>
      )}
    >
      <div className="erp-dev-tool-table-wrap">
        <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="岗位与办理事项">
          <thead><tr><th scope="col">岗位</th>{actions.map((item) => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
          <tbody>
            {displayedRoles.map((key) => (
              <tr key={key}>
                <th scope="row">{getRoleDisplayName(key)}</th>
                {actions.map((item) => (
                  <td key={item.key}>
                    {item.roleKeys.includes(key) ? (
                      <Button
                        size="small"
                        type="link"
                        aria-label={`查看 ${getRoleDisplayName(key)} ${item.label}`}
                        aria-pressed={item.key === action?.key && key === selectedRole}
                        onClick={() => onCell(scope, key, item.key)}
                      >
                        办理
                      </Button>
                    ) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {action ? (
        <>
          <WorkbenchFacts items={[
            { label: '岗位', value: getRoleDisplayName(selectedRole) },
            { label: '办理事项', value: action.label },
            { label: '办理要求', value: action.input },
            { label: '提交结果', value: action.handoff },
          ]}
          />
          <Space wrap>
            <DevReadingLink to={`${DEV_TASK_HANDLING_ROUTE}?${new URLSearchParams({ role: selectedRole, stage: action.key })}`} fromLabel="岗位责任矩阵">查看任务办理</DevReadingLink>
            {known ? <Button size="small" onClick={onEvidence}>查询此岗权限依据</Button> : <span>登记开发库未读到此岗。</span>}
          </Space>
        </>
      ) : null}
    </WorkbenchSection>
  )
}
