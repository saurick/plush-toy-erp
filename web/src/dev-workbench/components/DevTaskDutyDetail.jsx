import { useMemo } from 'react'
import { Alert, Button, Tag } from 'antd'
import Tabs from '@/common/components/navigation/SlidingTabs'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchFacts } from './WorkbenchPattern.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { MOBILE_HANDLING_LABELS, taskHandlingActions, taskHandlingPermissionKeys } from '../config/devTaskHandling.mjs'
import {
  buildPermissionRelationshipDetailRows,
  buildPermissionRelationshipEvidence,
  getPermissionRelationshipContext,
  PERMISSION_RELATIONSHIP_DETAIL_SCOPE,
  PERMISSION_RELATIONSHIP_VIEW_MODE,
} from '../config/devPermissionRelationshipGraph.mjs'
import { DEV_BUSINESS_RULES_ROUTE, DEV_STATUS_FLOWS_ROUTE, DEV_TASK_HANDLING_ROUTE } from '../config/devRoutes.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS } from '../pages/devFlowStateQuery.mjs'

function dutyFlowURL(row, role) {
  const process = row.processRefs?.[0]?.definition.processKey
  if (process) return `${DEV_BUSINESS_RULES_ROUTE}?${new URLSearchParams({ view: 'processes', process })}`
  const action = taskHandlingActions(DEV_FLOW_STATE_CATALOG, row.key).find(({ roleKeys }) => roleKeys.includes(role))
  if (!action) return ''
  return `${DEV_STATUS_FLOWS_ROUTE}?${new URLSearchParams({
    view: 'chain',
    chain: 'all',
    [DEV_FLOW_STATE_QUERY_KEYS.role]: role,
    [DEV_FLOW_STATE_QUERY_KEYS.roleStage]: action.stageKey,
    [DEV_FLOW_STATE_QUERY_KEYS.relationAction]: action.key,
  })}`
}

export default function DevTaskDutyDetail({
  row, role, roleLabel, view, onView, permissionInput, snapshot, loading, error, refresh, captureSourceContext,
}) {
  const permissionKeys = useMemo(() => taskHandlingPermissionKeys(DEV_FLOW_STATE_CATALOG, row, role), [row, role])
  const input = useMemo(() => ({
    ...permissionInput, viewMode: PERMISSION_RELATIONSHIP_VIEW_MODE.ROLE, targetKey: role,
  }), [permissionInput, role])
  const context = useMemo(() => getPermissionRelationshipContext(input), [input])
  const permissions = useMemo(() => view === 'access' && !loading && !error
    ? buildPermissionRelationshipDetailRows({ ...input, detailScope: PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL })
    : [], [input, view, loading, error])
  const evidence = useMemo(() => buildPermissionRelationshipEvidence({
    roleKeys: [role], accessByRoleKey: snapshot.access_by_role_key, approvalSettings: snapshot.approval_settings,
  }), [role, snapshot])
  const taskURL = `${DEV_TASK_HANDLING_ROUTE}?${new URLSearchParams({ role, stage: row.key })}`
  const flowURL = dutyFlowURL(row, role)
  return (
    <Tabs
      aria-label="办理事项详情视图"
      activeKey={view}
      onChange={onView}
      items={[
        {
          key: 'handling',
          label: '办理要求',
          children: (
            <>
              <WorkbenchFacts items={[
                { label: '办理岗位', value: roleLabel },
                { label: '业务范围', value: row.group },
                { label: '办理条件与输入', value: row.input },
                { label: '结果与交接', value: row.handoff },
                { label: '电脑 / 手机', value: `可办理 / ${MOBILE_HANDLING_LABELS[row.mobile]}` },
              ]}
              />
              <div className="erp-dev-permission-duty__links">
                <DevReadingLink to={taskURL} fromLabel="岗位职责" captureSourceContext={captureSourceContext}>查看任务办理</DevReadingLink>
                {flowURL ? (
                  <DevReadingLink
                    to={flowURL}
                    fromLabel="岗位职责"
                    directoryDestination={(href) => href === flowURL}
                    captureSourceContext={captureSourceContext}
                  >查看业务流程
                  </DevReadingLink>
                ) : null}
              </div>
            </>
          ),
        },
        {
          key: 'access',
          label: '权限依据',
          children: (
            <section className="erp-dev-permission-duty__evidence" aria-label="本项职责的权限依据">
              <p>权限依据对应{roleLabel}。实际办理仍需满足单据状态、任务分派及服务端校验。</p>
              {error ? <Alert
                type="warning"
                showIcon
                message="暂不能读取岗位的实际授权"
                description={error}
                action={<Button onClick={refresh}>刷新结果</Button>}
              /> : loading ? <p role="status">正在读取实际授权</p>
                : !context.ready ? <p>{context.issues.join('；') || '登记开发库未读到该岗位的实际授权。'}</p> : null}
              {permissionKeys.length ? (
                <ul className="erp-dev-permission-duty__permissions">
                  {permissionKeys.map((key) => {
                    const permission = permissions.find(({ permissionKey }) => permissionKey === key)
                    return (
                      <li key={key}>
                        <strong>{permission?.target || PermissionLabel[key] || key}</strong>
                        <code>{key}</code>
                        <Tag>{permission?.status || '待核对'}</Tag>
                        {permission?.result ? <span>{permission.result}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : <p>该事项的办理合同尚未登记具体权限。</p>}
              {context.ready && !loading && !error ? <WorkbenchFacts items={[
                { label: '授权来源', value: evidence.sources.join('、') || '待核对' },
                { label: '客户配置版本', value: evidence.configRevisions.join('、') || '未绑定' },
              ]}
              /> : null}
            </section>
          ),
        },
      ]}
    />
  )
}
