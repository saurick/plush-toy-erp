import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Tag, Typography } from 'antd'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import Table from '@/common/components/table/AppTable'
import SearchInput from '@/common/components/SearchInput'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import Tabs from '@/common/components/navigation/SlidingTabs'
import FilterChip from '@/common/components/navigation/FilterChip'
import { Loading } from '@/common/components/loading'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import WorkbenchRecordList from '../components/WorkbenchRecordList.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingLink, DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import DevPermissionNavigationOverview, { DevPermissionMobileOverview } from '../components/DevPermissionNavigationOverview.jsx'
import DevPermissionRelationshipGraph from '../components/DevPermissionRelationshipGraph.jsx'
import DevTaskResponsibilityMatrix, { exportTaskResponsibilityMatrix } from '../components/DevTaskResponsibilityMatrix.jsx'
import DevRoleResponsibilityGraph from '../components/DevRoleResponsibilityGraph.jsx'
import { buildRoleResponsibilityModel, buildTaskResponsibilityView, getTaskResponsibilityRoleOptions } from '../config/devRoleResponsibilities.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { WorkbenchEmpty, WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { readPermissionRelationshipSnapshot } from '../config/devPermissionRelationshipApi.mjs'
import { buildPermissionMobileEntries, buildPermissionRelationshipNavigationModel } from '../config/devPermissionNavigation.mjs'
import {
  PERMISSION_RELATIONSHIP_ALL_MODULES,
  PERMISSION_RELATIONSHIP_DETAIL_SCOPE,
  PERMISSION_RELATIONSHIP_VIEW_MODE,
  buildPermissionCapabilityGroups,
  buildPermissionRelationshipDetailRows,
  buildPermissionRelationshipEvidence,
  buildPermissionRelationshipModel,
  buildPermissionRelationshipModuleOptions,
  buildPermissionRelationshipTargetOptions,
  getPermissionRelationshipContext,
  resolvePermissionRelationshipTarget,
} from '../config/devPermissionRelationshipGraph.mjs'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS } from './devFlowStateQuery.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_PERMISSION_RELATIONSHIPS_ROUTE } from '../config/devRoutes.mjs'
import { buildFulfillmentRelations } from '../config/devFulfillmentRelations.mjs'
import { DEV_PERMISSION_ACCESS_VIEWS } from '../config/devWorkspaceTools.mjs'
import DevTaskDutyDetail from '../components/DevTaskDutyDetail.jsx'
import '../styles/dev-permission-relationships.css'

const { Text, Title } = Typography
const linkedPermissions = new Set(
  buildFulfillmentRelations(DEV_FLOW_STATE_CATALOG).flatMap(({ actions }) =>
    actions.flatMap((action) => action.permissionKeys)
  )
)
const { ROLE } = PERMISSION_RELATIONSHIP_VIEW_MODE
const ALL = PERMISSION_RELATIONSHIP_ALL_MODULES
const EMPTY = {
  roles: [],
  accounts: [],
  permissions: [],
  access_by_role_key: {},
  warehouse_options: [],
  approval_settings: null,
}
const resultTag = (status) => (
  <Tag
    color={
      ['可用', '已生效', '已配置'].includes(status)
        ? 'green'
        : ['受限', '未授予'].includes(status)
          ? 'orange'
          : undefined
    }
  >
    {status}
  </Tag>
)

export default function DevPermissionRelationshipsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const [snapshot, setSnapshot] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestRef = useRef(0)
  const abortRef = useRef(null)
  const evidenceRef = useRef(null)
  const responsibilityRef = useRef(null)
  const detailOpener = useRef(null)
  const dutySearch = useRef(null)
  const matrix = useRef(null)
  const matrixScroll = useRef(null)
  const lastDrawerRef = useRef('')
  const viewMode =
    searchParams.get('mode') === PERMISSION_RELATIONSHIP_VIEW_MODE.ACCOUNT
      ? PERMISSION_RELATIONSHIP_VIEW_MODE.ACCOUNT
      : ROLE
  const keyword = searchParams.get('q') || ''
  const restrictedOnly = searchParams.get('status') === 'restricted'
  const requestedTab = searchParams.get('tab')
  const showDuties = !DEV_PERMISSION_ACCESS_VIEWS.includes(requestedTab)
  const tabKey = showDuties ? 'details' : requestedTab === 'mobile' ? 'menu' : requestedTab
  const mobileDevice = requestedTab === 'mobile' || searchParams.get('device') === 'mobile'
  const panelKey = searchParams.get('panel')
  const graphDuties = searchParams.get('dutyView') === 'graph'
  const dutyQuery = (searchParams.get('dutyQuery') || '').trim()
  const dutyGroup = searchParams.get('matrixGroup')
  const selectedDutyRole = searchParams.get('matrixRole')
  const selectedDutyAction = searchParams.get('matrixAction')
  const panel = ['evidence', 'responsibilities'].includes(panelKey) || (showDuties && panelKey === 'duty') ? panelKey : ''
  const evidenceOpen = panel === 'evidence'
  const requestedModule = searchParams.has('module')
    ? searchParams.get('module')
    : ALL
  const targetOptions = useMemo(
    () =>
      buildPermissionRelationshipTargetOptions({
        viewMode,
        roles: snapshot.roles,
        accounts: snapshot.accounts,
      }),
    [viewMode, snapshot.roles, snapshot.accounts]
  )
  const requestedTarget = searchParams.get('target')
  const savedDutyRole = searchParams.get('dutyRole')
  const { key: targetKey, label: targetLabel, missing: missingTarget } = resolvePermissionRelationshipTarget(
    targetOptions, requestedTarget, viewMode === ROLE ? savedDutyRole : null,
  )
  const targetType = viewMode === ROLE ? '岗位' : '员工'
  const readingTarget = !loading && !error && Boolean(targetKey) && !missingTarget
  const contextInput = useMemo(
    () => ({
      viewMode,
      targetKey,
      roles: snapshot.roles,
      accounts: snapshot.accounts,
      permissions: snapshot.permissions,
      accessByRoleKey: snapshot.access_by_role_key,
    }),
    [viewMode, targetKey, snapshot]
  )
  const context = useMemo(
    () => getPermissionRelationshipContext(contextInput),
    [contextInput]
  )
  const dutyRoleOptions = useMemo(() => [
    { value: 'all', label: '全部岗位' },
    ...getTaskResponsibilityRoleOptions(snapshot.roles),
  ], [snapshot.roles])
  const wantedDutyRole = savedDutyRole ?? (viewMode === ROLE ? requestedTarget : context.roleKeys[0])
  const dutyRole = wantedDutyRole ?? 'all'
  const missingDutyRole = Boolean(dutyRole && !dutyRoleOptions.some(({ value }) => value === dutyRole))
  const roleLabel = useCallback((key) => dutyRoleOptions.find(({ value }) => value === key)?.label || getRoleDisplayName(key), [dutyRoleOptions])
  const dutyView = useMemo(() => buildTaskResponsibilityView(dutyRole, dutyGroup, dutyQuery), [dutyRole, dutyGroup, dutyQuery])
  const selectedDuty = dutyView.rows.find(({ key, roleKeys }) => key === selectedDutyAction && roleKeys.includes(selectedDutyRole))
  const allRows = useMemo(
    () =>
      tabKey === 'access' || evidenceOpen ? buildPermissionRelationshipDetailRows({
        ...contextInput,
        detailScope: PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL,
      }) : [],
    [tabKey, evidenceOpen, contextInput]
  )
  const groups = useMemo(
    () => buildPermissionCapabilityGroups(allRows, { keyword, restrictedOnly }),
    [allRows, keyword, restrictedOnly]
  )
  const selectedGroup =
    requestedModule === ALL
      ? groups[0]
      : groups.find((group) => group.key === requestedModule)
  const moduleOptions = useMemo(
    () => buildPermissionRelationshipModuleOptions(snapshot.permissions),
    [snapshot.permissions]
  )
  const requestedModuleLabel =
    moduleOptions.find((option) => option.value === requestedModule)?.label ||
    '所选业务能力'
  const navigationModel = useMemo(
    () =>
      tabKey === 'menu' && !mobileDevice
        ? buildPermissionRelationshipNavigationModel(contextInput)
        : null,
    [tabKey, mobileDevice, contextInput]
  )
  const mobileEntries = useMemo(
    () => tabKey === 'menu' && mobileDevice ? buildPermissionMobileEntries(contextInput) : [],
    [tabKey, mobileDevice, contextInput],
  )
  const evidence = useMemo(
    () =>
      evidenceOpen
        ? buildPermissionRelationshipEvidence({
            roleKeys: context.roleKeys,
            accessByRoleKey: snapshot.access_by_role_key,
            approvalSettings: snapshot.approval_settings,
          })
        : null,
    [evidenceOpen, context, snapshot]
  )
  // Full account, scope and approval diagnostics are computed only on request.
  const evidenceRows = useMemo(() => {
    if (!evidenceOpen) return []
    const model = buildPermissionRelationshipModel({
      ...contextInput,
      moduleKey: ALL,
      warehouseOptions: snapshot.warehouse_options,
      approvalSettings: snapshot.approval_settings,
    })
    const rows =
      searchParams.get('scope') === PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL
        ? allRows
        : allRows.filter((row) => row.status !== '未授予')
    return [...model.contextRows, ...rows]
  }, [evidenceOpen, contextInput, snapshot, allRows, searchParams])

  const globalModel = useMemo(
    () =>
      tabKey === 'graph' || evidenceOpen ? buildPermissionRelationshipModel({
        ...contextInput,
        moduleKey: ALL,
        warehouseOptions: snapshot.warehouse_options,
        approvalSettings: snapshot.approval_settings,
      }) : null,
    [tabKey, evidenceOpen, contextInput, snapshot]
  )
  const graphModel = useMemo(
    () =>
      tabKey !== 'graph' || !requestedModule || requestedModule === ALL
        ? globalModel
        : buildPermissionRelationshipModel({
            ...contextInput,
            moduleKey: requestedModule,
            warehouseOptions: snapshot.warehouse_options,
            approvalSettings: snapshot.approval_settings,
          }),
    [tabKey, requestedModule, globalModel, contextInput, snapshot]
  )
  const responsibilityModel = useMemo(
    () =>
      panel === 'responsibilities' && readingTarget && context.roles.length
        ? buildRoleResponsibilityModel({
            ...contextInput,
            permissions: snapshot.permissions,
            moduleKey: ALL,
          })
        : null,
    [panel, readingTarget, context.roles.length, contextInput, snapshot.permissions]
  )

  const updateSearch = useCallback(
    (patch, { replace = false } = {}) => {
      const next = new URLSearchParams(searchParams)
      Object.entries(patch).forEach(([key, value]) => {
        if (key === 'module') {
          if (value === ALL || value == null) next.delete(key)
          else next.set(key, value)
        } else if (value || (value === '' && ['target', 'dutyRole'].includes(key))) next.set(key, value)
        else next.delete(key)
      })
      setSearchParams(next, { replace, state })
    },
    [searchParams, setSearchParams, state]
  )

  const load = useCallback(async () => {
    const request = ++requestRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError('')
    try {
      const next = await readPermissionRelationshipSnapshot({
        signal: controller.signal,
      })
      if (request === requestRef.current) setSnapshot(next)
    } catch (failure) {
      if (request === requestRef.current) {
        setError(
          failure.userMessage || getActionErrorMessage(failure, '读取权限结果')
        )
      }
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    return () => {
      requestRef.current += 1
      abortRef.current?.abort()
    }
  }, [load])

  useEffect(() => {
    if (showDuties || loading || error || !targetOptions.length || pathname !== DEV_PERMISSION_RELATIONSHIPS_ROUTE) return
    const next = new URLSearchParams(searchParams)
    for (const key of ['view', 'focus']) next.delete(key)
    if (requestedTarget == null && targetKey) {
      if (savedDutyRole == null) next.set('dutyRole', dutyRole)
      next.set('target', targetKey)
    }
    if (viewMode === ROLE) next.delete('mode')
    if (requestedModule === ALL) next.delete('module')
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true, state })
    }
  }, [
    loading,
    error,
    showDuties,
    pathname,
    targetOptions.length,
    searchParams,
    requestedTarget,
    savedDutyRole,
    targetKey,
    dutyRole,
    viewMode,
    requestedModule,
    state,
    setSearchParams,
  ])

  useEffect(() => {
    if (panel) lastDrawerRef.current = panel
  }, [panel])

  const updateMenuSearch = (patch) => updateSearch({
    ...(savedDutyRole == null ? { dutyRole } : {}),
    ...patch,
  })
  const changeTarget = (mode, target) =>
    updateMenuSearch({
      mode: mode === ROLE ? '' : mode,
      target,
      module: ALL,
      q: '',
      status: '',
      panel: '',
      duty: '',
      activity: '',
      scope: '',
    })
  useLayoutEffect(() => {
    const position = state?.flowRestoreFrame?.sourceContext?.dutyMatrixScroll || matrixScroll.current
    if (showDuties && !graphDuties && position) matrix.current?.scrollTo(position)
  }, [showDuties, graphDuties, state?.flowRestoreFrame?.sourceContext?.dutyMatrixScroll])

  const closePanel = () => updateSearch({ panel: '', dutyPanel: '' })
  const changeTab = (tab) =>
    updateSearch({ tab, device: mobileDevice ? 'mobile' : '', panel: '' })
  const changeDutyFilter = (patch) => updateSearch({ ...patch, panel: '', matrixRole: '', matrixAction: '' })
  const changeDutyRole = (role) => changeDutyFilter({
    dutyRole: role,
    matrixGroup: '',
    dutyQuery: '',
  })
  const openDuty = (role, row, opener) => {
    detailOpener.current = opener
    updateSearch({ matrixRole: role, matrixAction: row.key, panel: 'duty', dutyPanel: '' })
  }
  const captureDutyContext = () => ({ dutyMatrixScroll: matrixScroll.current })
  const restoreDutyFocus = () => {
    const cell = [...document.querySelectorAll('[data-duty-action][data-duty-role]')].find((element) =>
      element.dataset.dutyAction === selectedDutyAction && element.dataset.dutyRole === selectedDutyRole,
    )
    const source = detailOpener.current?.isConnected ? detailOpener.current : cell
    if (source) source.focus({ preventScroll: true })
    else dutySearch.current?.focus({ preventScroll: true })
  }
  const openRoleSettings = (roleKey) =>
    navigate(
      `/erp/system/permissions?tab=roles&role=${encodeURIComponent(roleKey)}`
    )
  const chainURL = (item) => {
    const params = new URLSearchParams({
      view: 'chain',
      chain: 'all',
      [DEV_FLOW_STATE_QUERY_KEYS.relationPermission]: item.key,
    })
    const roleKey =
      viewMode === ROLE
        ? targetKey
        : context.roleKeys.length === 1
          ? context.roleKeys[0]
          : ''
    if (roleKey) params.set(DEV_FLOW_STATE_QUERY_KEYS.role, roleKey)
    return `/__dev/status-flows?${params}`
  }
  const openDutyChain = (duty, selectedAction) => {
    const action =
      duty.actions.find((item) => item.key === selectedAction) ||
      duty.actions[0]
    if (!action) return
    const params = new URLSearchParams({
      view: 'chain',
      chain: 'all',
      [DEV_FLOW_STATE_QUERY_KEYS.role]: duty.roleKey,
      [DEV_FLOW_STATE_QUERY_KEYS.roleStage]: duty.stageKey,
      [DEV_FLOW_STATE_QUERY_KEYS.relationAction]: action.key,
    })
    navigate(`/__dev/status-flows?${params}`)
  }
  const notice = context.special
    ? '系统保留账号没有独立会话结果，不能按普通岗位推导可用能力。'
    : context.blocked
      ? context.blockedReason
      : context.issues.length
        ? context.issues.join('；')
        : context.projectionOnly
          ? '当前为多岗位合并参考，实际可用范围以员工登录后的权限结果为准。'
          : ''
  const capabilityColumns = [
    {
      title: '功能',
      dataIndex: 'label',
      render: (label, item) => (
        <span className="erp-dev-permission-function">
          <Text>{label}</Text>
          {keyword && item.status === '未授予' ? (
            <Text type="secondary">{item.result}</Text>
          ) : null}
        </span>
      ),
    },
    {
      title: '结果',
      dataIndex: 'status',
      width: 240,
      render: (status, item) => (
        <span className="erp-dev-permission-function">
          {resultTag(status)}
          {status === '受限' ? <Text>{item.result}</Text> : null}
        </span>
      ),
    },
    {
      title: '授权类别',
      key: 'responsibility',
      width: 100,
      render: (_, item) =>
        [...new Set(item.grants.map((grant) => grant.relation))].join('、'),
    },
    {
      title: '关联',
      key: 'flow',
      width: 96,
      render: (_, item) => {
        if (!linkedPermissions.has(item.key)) return null
        const to = chainURL(item)
        return <DevReadingLink to={to} fromLabel="授权明细" directoryDestination={(href) => href === to}>业务链路</DevReadingLink>
      },
    },
  ]
  const evidenceColumns = [
    { title: '来源', dataIndex: 'source', width: 130 },
    { title: '关系', dataIndex: 'relation', width: 120 },
    { title: '对象', dataIndex: 'target', width: 180 },
    { title: '说明', dataIndex: 'result' },
    { title: '状态', dataIndex: 'status', width: 100, render: resultTag },
  ]

  const detailsView = (
    <div
      className="erp-dev-permission-capabilities"
      aria-label="岗位与业务能力"
    >
      <Directory
        className="erp-dev-permission-capabilities__groups"
        aria-label="业务能力"
        title={<strong>业务能力目录</strong>}
      >
        <div className="erp-directory-list">
          {groups.map((group) => (
            <DirectoryItem
              key={group.key}
              className="erp-directory-item--stacked"
              aria-pressed={selectedGroup?.key === group.key}
              onClick={() => updateSearch({ module: group.key })}
            >
              <span>{group.label}</span>
              <small>
                {group.available ? `${group.available} 项可用` : ''}
                {group.available && group.restricted ? ' · ' : ''}
                {group.restricted
                    ? `${group.restricted} 项${group.items.every((item) => item.status === '未授予') ? '未授予' : '受限'}`
                    : ''}
              </small>
            </DirectoryItem>
            ))}
        </div>
      </Directory>
      <section
        className="erp-dev-permission-capabilities__results"
        aria-label="功能与可用结果"
      >
        {selectedGroup ? (
          <>
            <div className="erp-permission-relationship__section-head">
              <Text strong>
                {targetLabel} <span aria-hidden="true">→</span>{' '}
                {selectedGroup.label}
              </Text>
            </div>
            <WorkbenchRecordList
              recordLabel={(row) => row.label}
              detailTitle="功能与可用结果"
              key={`${viewMode}/${targetKey}/${selectedGroup.key}/${keyword}/${restrictedOnly}`}
              rowKey="key"
              columns={capabilityColumns}
              dataSource={selectedGroup.items}
              scroll={{ x: 680 }}
              pagination={{
                  ...DEV_PAGINATION,
                  pageSize: 10,
                  hideOnSinglePage: true,
                }}
            />
          </>
          ) : (
            <WorkbenchEmpty
              title={
                requestedModule !== ALL && !keyword && !restrictedOnly
                  ? `${targetLabel}未授予“${requestedModuleLabel}”模块权限`
                  : '没有匹配的功能'
              }
              action={
                <Button
                  onClick={() =>
                    updateSearch({
                      q: '',
                      status: '',
                      module: ALL,
                    })
                  }
                >
                  查看全部能力
                </Button>
              }
            />
          )}
      </section>
    </div>
  )
  const summaryItems = [
    ['accounts', '关联账号'],
    ['roles', '关联岗位'],
    [
      'effectivePermissions',
      context.projectionOnly ? '岗位合并可用功能' : '最终可用功能',
    ],
    ['blockedPermissions', '岗位已选但受限'],
    ['pages', '可进入页面'],
    ['approvals', '审批责任'],
  ]
  const permissionFeedback = () => {
    if (loading) return <Loading title="正在读取权限结果" description={null} />
    if (error) {
      return (
        <Alert
          type="error"
          showIcon
          message="权限结果读取失败"
          description={error}
          action={<Button onClick={load}>重试</Button>}
        />
      )
    }
    if (missingTarget) return <WorkbenchEmpty title={`登记开发库未读到所选${targetType}`} />
    return targetKey ? null : <WorkbenchEmpty title="请选择要查看的岗位或员工" />
  }
  const renderPanel = (content, allowUnverified = false) => {
    if (!readingTarget) return permissionFeedback()
    if (!allowUnverified && (context.blocked || context.special || !context.ready)) {
      return notice ? null : (
        <Empty description="当前对象没有可核对的岗位结果" />
      )
    }
    return (
      <div className="erp-permission-relationship__active-panel">{content}</div>
    )
  }

  return (
    <div className="erp-dev-permission-relationships-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader title={<Title level={1}>岗位与任务</Title>}>
        <DevReadingReturn ready={showDuties || !loading} />
      </DevPageHeader>
      <main className="erp-dev-permission-relationships-shell">
        {showDuties ? (
          <>
            <WorkbenchToolbar
              surface
              role="group"
              aria-label="岗位职责工具"
              tools={!graphDuties ? (
                <Button disabled={!dutyView.rows.length} onClick={() => exportTaskResponsibilityMatrix(dutyView, roleLabel)}>
                  导出矩阵
                </Button>
              ) : null}
            >
              <Segmented
                aria-label="岗位职责视图"
                options={[{ label: '责任矩阵', value: 'matrix' }, { label: '职责图', value: 'graph' }]}
                value={graphDuties ? 'graph' : 'matrix'}
                onChange={(value) => updateSearch({ dutyView: value === 'graph' ? value : '', panel: '' })}
              />
              <Select
                showSearch
                allowClear
                className="erp-dev-permission-matrix__role-filter"
                aria-label="选择要查看的岗位"
                placeholder="选择岗位"
                value={dutyRole || undefined}
                options={missingDutyRole ? [{ value: dutyRole, label: '未读到所选岗位' }, ...dutyRoleOptions] : dutyRoleOptions}
                optionFilterProp="label"
                onChange={(role) => changeDutyRole(role || '')}
              />
              <Select
                aria-label="办理事项范围"
                className="erp-dev-permission-matrix__scope-filter"
                value={dutyView.scope}
                options={[{ value: 'all', label: '全部业务范围' }, ...dutyView.groups.map((value) => ({ value, label: value }))]}
                onChange={(scope) => changeDutyFilter({ matrixGroup: scope === 'all' ? '' : scope })}
              />
              <SearchInput
                aria-label="搜索岗位职责"
                ref={dutySearch}
                className="erp-dev-permission-matrix__search"
                placeholder="搜索动作、输入或交接"
                allowClear
                submitOnClear
                value={dutyQuery}
                onSearch={(q) => changeDutyFilter({ dutyQuery: q.trim() })}
              />
            </WorkbenchToolbar>
            <DevTaskResponsibilityMatrix
              view={dutyView}
              graphView={graphDuties}
              missingRole={missingDutyRole}
              roleLabel={roleLabel}
              selectedRole={selectedDutyRole}
              selectedAction={selectedDutyAction}
              onCell={openDuty}
              onClear={() => changeDutyFilter({ matrixGroup: '', dutyQuery: '' })}
              tableRef={matrix}
              onTableScroll={({ currentTarget }) => { matrixScroll.current = { left: currentTarget.scrollLeft, top: currentTarget.scrollTop } }}
            />
          </>
        ) : (
          <>
            <WorkbenchToolbar
              surface
              role="group"
              className="erp-permission-relationship__toolbar"
              aria-label="选择查看对象"
              tools={(
                <Button icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={load}>
                  刷新结果
                </Button>
          )}
            >
              <Segmented
                aria-label="选择按岗位或按员工查看"
                value={viewMode}
                options={[
                { label: '按岗位', value: ROLE },
                {
                  label: '按员工',
                  value: PERMISSION_RELATIONSHIP_VIEW_MODE.ACCOUNT,
                },
              ]}
                onChange={(mode) => {
                const options = buildPermissionRelationshipTargetOptions({
                  viewMode: mode,
                  roles: snapshot.roles,
                  accounts: snapshot.accounts,
                })
                changeTarget(mode, options[0]?.value ?? null)
              }}
              />
              <Select
                showSearch
                aria-label={`选择要查看的${targetType}`}
                value={targetKey || undefined}
                options={missingTarget ? [
                  { value: targetKey, label: `所选${targetType}（${targetKey}）`, disabled: true },
                  ...targetOptions,
                ] : targetOptions}
                optionFilterProp="label"
                placeholder={viewMode === ROLE ? '选择岗位' : '选择员工'}
                onChange={(target) => changeTarget(viewMode, target || '')}
              />
              <div className="erp-dev-permission-lookups">
                <Button
                  ref={responsibilityRef}
                  disabled={!targetKey || missingTarget || !context.roles.length}
                  onClick={() => updateSearch({ panel: 'responsibilities' })}
                >
                  核对岗位配置
                </Button>
                <Button
                  ref={evidenceRef}
                  disabled={!targetKey || missingTarget}
                  onClick={() => updateSearch({ panel: 'evidence' })}
                >
                  查看依据
                </Button>
              </div>
              {tabKey === 'access' ? (
                <div className="erp-dev-permission-search">
                  <SearchInput
                    aria-label="搜索功能"
                    placeholder="搜索功能"
                    allowClear
                    value={keyword}
                    onSearch={(q) => updateSearch({ q: q.trim(), module: ALL })}
                  />
                  <FilterChip
                    selected={restrictedOnly}
                    onClick={() => updateSearch({ status: restrictedOnly ? '' : 'restricted', module: ALL })}
                  >
                    只看受限
                  </FilterChip>
                </div>
            ) : null}
              <Text type="secondary">登记开发库 · 只读查询</Text>
            </WorkbenchToolbar>
            <WorkbenchSurface as="section" className="erp-permission-relationship">
              {notice && readingTarget ? (
                <Alert type="warning" showIcon message={notice} />
          ) : null}
              <Tabs
                className="erp-permission-relationship__tabs"
                aria-label="有效权限视图"
                activeKey={tabKey}
                onChange={changeTab}
                destroyOnHidden
                items={[
              {
                key: 'menu',
                label: '可见菜单',
                children: (
                  <>
                    <WorkbenchToolbar aria-label="可见菜单设备">
                      <Segmented
                        aria-label="可见菜单设备"
                        options={[{ value: 'desktop', label: '电脑' }, { value: 'mobile', label: '手机' }]}
                        value={mobileDevice ? 'mobile' : 'desktop'}
                        onChange={(device) => updateSearch({ tab: 'menu', device: device === 'mobile' ? device : '', panel: '' })}
                      />
                    </WorkbenchToolbar>
                    {mobileDevice ? renderPanel(
                      <DevPermissionMobileOverview entries={mobileEntries} projectionOnly={context.projectionOnly} />,
                      true,
                    ) : renderPanel(navigationModel ? <DevPermissionNavigationOverview model={navigationModel} /> : null)}
                  </>
                ),
              },
              {
                key: 'access',
                label: '授权明细',
                children: renderPanel(detailsView),
              },
              {
                key: 'graph',
                label: '权限关系图',
                children: renderPanel(graphModel ? (
                  <DevPermissionRelationshipGraph
                    model={graphModel}
                    moduleKey={requestedModule}
                    moduleOptions={moduleOptions}
                    targetLabel={targetLabel}
                    onChangeModule={(module) => updateSearch({ module })}
                    onOpenDetails={() => changeTab('access')}
                    onOpenEvidence={() => updateSearch({ panel: 'evidence' })}
                  />
                ) : null),
              },
            ]}
              />
            </WorkbenchSurface>
          </>
        )}
      </main>
      <Drawer
        title={panel === 'duty'
          ? `${roleLabel(selectedDutyRole) || '岗位'} · ${selectedDuty?.label || '办理事项'}`
          : `${targetLabel || '当前对象'} · ${panel === 'responsibilities' ? '岗位配置核对' : '权限依据'}`}
        open={Boolean(panel)}
        onClose={closePanel}
        width={panel === 'duty' || (!panel && lastDrawerRef.current === 'duty') ? 'min(640px, 100vw)' : 'min(1080px, 100vw)'}
        afterOpenChange={(open) => {
          if (!open) {
            if (lastDrawerRef.current === 'duty') {
              restoreDutyFocus()
              return
            }
            const trigger =
              lastDrawerRef.current === 'responsibilities'
                ? responsibilityRef
                : evidenceRef
            trigger.current?.focus({ preventScroll: true })
          }
        }}
      >
        {panel === 'duty' ? selectedDuty ? (
          <DevTaskDutyDetail
            row={selectedDuty}
            role={selectedDutyRole}
            roleLabel={roleLabel(selectedDutyRole)}
            view={searchParams.get('dutyPanel') === 'access' ? 'access' : 'handling'}
            onView={(view) => updateSearch({ dutyPanel: view === 'access' ? view : '' })}
            permissionInput={contextInput}
            snapshot={snapshot}
            loading={loading}
            error={error}
            refresh={load}
            captureSourceContext={captureDutyContext}
          />
        ) : <WorkbenchEmpty title="当前筛选中没有这项职责" /> : null}
        {panel && panel !== 'duty' && !readingTarget ? permissionFeedback() : null}
        {evidenceOpen && evidence && readingTarget ? (
          <div className="erp-dev-permission-evidence">
            {targetKey && context.ready ? (
              <div
                className="erp-permission-relationship__summary"
                aria-label="权限关系汇总"
              >
                <Text type="secondary">全部模块汇总</Text>
                {summaryItems.map(([key, label]) => (
                  <span key={key}>
                    {label}{' '}
                    <strong>{globalModel.summary[key] ?? '待核对'}</strong>
                  </span>
                ))}
              </div>
            ) : null}
            <dl
              className="erp-permission-relationship__evidence"
              aria-label="当前权限证据版本"
            >
              {[
                ['权限结果来源', evidence.sources.join('、') || '尚未读取'],
                [
                  '客户配置版本',
                  evidence.configRevisions.join('、') || '未绑定',
                ],
                ['产品版本', evidence.productVersions.join('、') || '未绑定'],
                [
                  '审批设置版本',
                  evidence.approvalRevision ||
                    (evidence.approvalPartial ? '读取不完整' : '未绑定'),
                ],
                [
                  '最近读取时间',
                  snapshot.read_at
                    ? new Date(snapshot.read_at).toLocaleString('zh-CN')
                    : '尚未读取',
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {snapshot.approval_settings?.partial ? (
              <Text type="warning">审批责任读取不完整。</Text>
            ) : null}
            <div className="erp-dev-permission-evidence__head">
              <Text strong>权限明细</Text>
              <FilterChip
                selected={
                  searchParams.get('scope') ===
                  PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL
                }
                onClick={() =>
                  updateSearch({
                    scope:
                      searchParams.get('scope') ===
                      PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL
                        ? ''
                        : PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL,
                  })
                }
              >
                包含未授予
              </FilterChip>
            </div>
            <Table
              rowKey="rowKey"
              size="small"
              columns={evidenceColumns}
              scroll={{ x: 760 }}
              dataSource={evidenceRows}
              pagination={{
                ...DEV_PAGINATION,
                pageSize: 12,
                hideOnSinglePage: true,
              }}
            />
            <Text type="secondary">
              本页只读。修改权限请进入权限配置；单据能否操作还需满足业务状态与责任条件。
            </Text>
          </div>
        ) : null}
        {panel === 'responsibilities' && responsibilityModel ? (
          <DevRoleResponsibilityGraph
            model={responsibilityModel}
            selectedKey={searchParams.get('duty') || ''}
            actionKey={searchParams.get('activity') || ''}
            onSelect={(duty) => updateSearch({ duty, activity: '' })}
            onSelectAction={(activity) => updateSearch({ activity })}
            onOpenRole={openRoleSettings}
            onOpenChain={openDutyChain}
            onViewRole={(role) =>
              updateMenuSearch({
                mode: '',
                target: role,
                tab: 'access',
                panel: '',
                module: ALL,
                q: '',
                status: '',
              })
            }
          />
        ) : panel === 'responsibilities' && readingTarget ? (
          <WorkbenchEmpty title="当前对象没有可核对的岗位配置" />
        ) : null}
      </Drawer>
    </div>
  )
}
