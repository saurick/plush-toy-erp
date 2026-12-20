import {
  Typography,
  Alert,
  Button,
  Form,
  Popover,
  Space,
  Tag,
} from 'antd'
import React, { useId, useState } from 'react'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import Table from '@/common/components/table/AppTable'
import { tableColumnsMinimumWidth } from '@/common/components/table/tableColumns.mjs'
import BusinessCellStack from '../business-list/BusinessCellStack.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import { normalizeStringList } from '../../utils/permissionCenterAccess.mjs'
import {
  buildPermissionNavigationPlacement,
  getPermissionPageAccessReason,
  getPermissionPageEntry,
  groupPermissionPages,
} from '../../utils/permissionNavigation.mjs'
import { warehouseScopeModes } from './permissionCenterModel.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const ROLE_PAGE_ACCESS_FILTERS = {
  ALL: '',
  EFFECTIVE: 'effective',
  BLOCKED: 'blocked',
}

function PermissionImpactMap({ permissions = [], permissionKeys = [] }) {
  const selected = normalizeStringList(permissionKeys)
    .map((key) => permissions.find((item) => item.key === key))
    .filter(Boolean)
  const rows = selected.map((permission, index) => ({
    ...permission,
    rowID: `permission-impact-${index + 1}`,
    pages: Array.isArray(permission.usage?.pages) ? permission.usage.pages : [],
  }))

  const uniqueLabels = (values = []) => [
    ...new Set(values.map((item) => String(item || '').trim()).filter(Boolean)),
  ]

  const columns = [
    { align: 'left', title: '功能', dataIndex: 'label', width: 220 },
    {
      align: 'left',
      title: '适用页面',
      dataIndex: 'pages',
      width: 220,
      render: (items, record) => {
        const pageLabels = uniqueLabels(
          items.map(
            (item) =>
              getPermissionPageEntry({
                key: item.key,
                label: item.pageLabel,
              }).label
          )
        )
        if (pageLabels.length === 0) {
          return record.usage?.backendOnly ? (
            <Text type="secondary">不对应单独页面</Text>
          ) : (
            <Text type="secondary">尚未登记明确页面</Text>
          )
        }
        return (
          <Space wrap size={[4, 4]}>
            {pageLabels.map((label) => (
              <Tag key={label}>{label}</Tag>
            ))}
          </Space>
        )
      },
    },
    {
      align: 'left',
      title: '页面区域',
      width: 180,
      render: (_, record) => {
        const sectionLabels = uniqueLabels(
          record.pages.map((item) => item.sectionLabel)
        )
        return sectionLabels.length > 0
          ? sectionLabels.join('、')
          : '页面通用区域'
      },
    },
    {
      align: 'left',
      title: '可用操作',
      width: 190,
      render: (_, record) => {
        const actionLabels = uniqueLabels(
          record.pages.map((item) => item.actionLabel)
        )
        return (
          actionLabels.join('、') ||
          record.usage?.defaultActionLabel ||
          '进入页面后可使用'
        )
      },
    },
    {
      title: '使用限制',
      width: 260,
      render: (_, record) => (
        <Text type="secondary">
          {record.usage?.restrictions?.length > 0
            ? record.usage.restrictions.join('；')
            : '以公司当前设置、业务状态和任务负责人为准'}
        </Text>
      ),
    },
  ]

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Paragraph type="secondary" className="erp-business-inline-note">
        页面可进入，不等于页面内所有操作都可用；查看、创建、修改、审核、过账和取消分别控制。
      </Paragraph>
      <Table
        sticky
        rowKey="rowID"
        size="small"
        tableLayout="fixed"
        scroll={{ x: tableColumnsMinimumWidth(columns) }}
        pagination={false}
        dataSource={rows}
        locale={{ emptyText: <Empty description="当前岗位尚未选择功能" /> }}
        columns={columns}
      />
    </Space>
  )
}

function EffectiveRoleAccessOverview({ access = null, loading = false }) {
  const [pageFilter, setPageFilter] = useState(ROLE_PAGE_ACCESS_FILTERS.ALL)
  const [moduleFilter, setModuleFilter] = useState('all')
  const verified = !loading && access?.is_final === true
  const pages = verified && Array.isArray(access?.pages) ? access.pages : []
  const groups = groupPermissionPages(pages)
  const selectedModule = groups.some((group) => group.key === moduleFilter)
    ? moduleFilter
    : 'all'
  const selectedGroups = groups.filter(
    (group) => selectedModule === 'all' || group.key === selectedModule
  )
  const selectedPages = selectedGroups.flatMap((group) => group.items)
  const effectiveCount = selectedPages.filter(
    (page) => page.effective === true
  ).length
  const blockedCount = selectedPages.length - effectiveCount
  const matchesFilter = (page) =>
    pageFilter === ROLE_PAGE_ACCESS_FILTERS.ALL ||
    (pageFilter === ROLE_PAGE_ACCESS_FILTERS.EFFECTIVE
      ? page.effective === true
      : page.effective !== true)
  const pageRows = selectedGroups.flatMap((group) => {
    const items = group.items.filter(matchesFilter)
    return items.length
      ? [
          {
            rowID: `group-${group.key}`,
            group: true,
            label: group.title,
            count: items.length,
          },
          ...items.map((page) => ({ ...page, rowID: page.key || page.path })),
        ]
      : []
  })
  const visibleCount = pageRows.filter((row) => !row.group).length
  const sourceLabel =
    access?.is_preview === true || access?.source === 'local_permission_draft'
      ? '未保存的岗位设置'
      : access?.source === 'role_disabled'
        ? '岗位已停用'
        : access?.source === 'control_plane_rbac'
          ? '系统管理权限'
          : access?.is_final === true
            ? '已按公司当前启用配置核对'
            : '尚未完成公司配置核对'
  const pageCell = (row) => ({ colSpan: row.group ? 0 : 1 })

  return (
    <div className="erp-role-effective-access">
      <div className="erp-role-effective-access__operations">
        <div className="erp-role-effective-access__summary">
          <div className="erp-role-effective-access__source">
            <Text type="secondary">{sourceLabel}</Text>
            <SupplementalHelp
              label="页面访问"
              aria-label="页面访问说明"
              title="页面访问说明"
              content={
                <div className="erp-permission-help">
                  岗位授权与公司启用范围共同决定能否进入页面；页面内的操作还会单独校验。
                </div>
              }
            />
            {access?.is_preview === true ? (
              <Text type="secondary">当前调整保存后生效</Text>
            ) : null}
          </div>
          {access?.config_revision ? (
            <Popover
              title="当前配置版本"
              content={
                <div className="erp-role-effective-access__revision">
                  <Text copyable={{ text: access.config_revision }}>
                    {access.config_revision}
                  </Text>
                </div>
              }
              trigger="click"
            >
              <ToolbarButton>查看配置版本</ToolbarButton>
            </Popover>
          ) : null}
        </div>
        {!verified ? (
          <Alert
            type="warning"
            showIcon
            message={
              loading ? '正在核对页面访问结果' : '页面访问结果尚未完成核对'
            }
            description="当前不展示未经公司启用配置核对的可进入页面；读取完成后再确认访问范围。"
          />
        ) : null}
        <div className="erp-role-effective-access__toolbar">
          <FilterChipGroup
            className="erp-role-effective-access__modules"
            aria-label="筛选业务模块"
            disabled={!verified}
            value={selectedModule}
            onChange={setModuleFilter}
            options={[
              { value: 'all', label: '全部模块', count: verified ? pages.length : undefined },
              ...groups.map((group) => ({
                value: group.key,
                label: group.title,
                count: group.items.length,
              })),
            ]}
          />
          <div className="erp-role-effective-access__filters">
            <BusinessStatusFilter
              aria-label="筛选页面访问"
              allLabel="全部页面"
              value={pageFilter}
              onChange={setPageFilter}
              disabled={!verified}
              showCounts={verified}
              counts={{
                [ROLE_PAGE_ACCESS_FILTERS.EFFECTIVE]: effectiveCount,
                [ROLE_PAGE_ACCESS_FILTERS.BLOCKED]: blockedCount,
              }}
              options={[
                { label: '可进入', value: ROLE_PAGE_ACCESS_FILTERS.EFFECTIVE },
                { label: '不可进入', value: ROLE_PAGE_ACCESS_FILTERS.BLOCKED },
              ]}
            />
          </div>
          <Text type="secondary" className="erp-role-effective-access__count">
            显示 {visibleCount} 页
          </Text>
        </div>
      </div>
      <div
        className="erp-role-effective-access__results"
        role="region"
        aria-label="页面访问结果"
      >
        <Table
          rowKey="rowID"
          className="erp-role-effective-access__table"
          size="small"
          loading={loading}
          pagination={false}
          dataSource={pageRows}
          sticky
          scroll={{ x: 720 }}
          rowClassName={(row) =>
            row.group
              ? 'erp-role-effective-access__module'
              : 'erp-role-effective-access__page'
          }
          locale={{ emptyText: <Empty description="此筛选下暂无页面" /> }}
          columns={[
            {
              align: 'left',
              title: '模块 / 页面',
              dataIndex: 'label',
              width: 190,
              onCell: (row) => ({ colSpan: row.group ? 4 : 1 }),
              render: (label, row) =>
                row.group ? (
                  <Space size={8}>
                    <Text strong>{label}</Text>
                    <Text type="secondary">{row.count} 页</Text>
                  </Space>
                ) : (
                  label
                ),
            },
            {
              align: 'left',
              title: '岗位授权',
              dataIndex: 'rbac_granted',
              width: 104,
              onCell: pageCell,
              render: (value) => (
                <Text type="secondary">
                  {value === true ? '已授权' : '未授权'}
                </Text>
              ),
            },
            {
              align: 'left',
              title: '页面访问',
              dataIndex: 'effective',
              width: 112,
              onCell: pageCell,
              render: (value) =>
                value === true ? (
                  <Tag color="green">可进入</Tag>
                ) : (
                  <Tag color="red">不可进入</Tag>
                ),
            },
            {
              align: 'left',
              title: '受限原因 / 核对方向',
              onCell: pageCell,
              render: (_, page) => getPermissionPageAccessReason(page),
            },
          ]}
        />
      </div>
    </div>
  )
}

function NavigationPlacementOverview({
  access = null,
  roleKey = '',
  dirty = false,
  loading = false,
}) {
  const normalizedRoleKey = String(roleKey || '').trim()
  const accessRoleKey = String(access?.role_key || '').trim()
  if (loading) {
    return (
      <Text type="secondary" role="status">
        正在读取岗位菜单…
      </Text>
    )
  }

  if (
    access?.is_final !== true ||
    (normalizedRoleKey && accessRoleKey !== normalizedRoleKey)
  ) {
    return (
      <Alert
        type="warning"
        showIcon
        message="暂不能生成岗位菜单"
        description="请先核对页面访问结果，读取完成后再查看菜单。"
      />
    )
  }

  const { sections } = buildPermissionNavigationPlacement({ access })
  return (
    <section className="erp-role-navigation-preview" aria-label="岗位实际菜单">
      <div className="erp-role-navigation-preview__head">
        <div>
          <Text strong>侧栏入口</Text>
          <Paragraph type="secondary">
            菜单按岗位权限和业务模块生成，模块内只显示该岗位获准的页面。
          </Paragraph>
        </div>
        {dirty ? <Tag color="orange">未保存的功能草稿</Tag> : null}
      </div>
      <div className="erp-role-navigation-preview__grid">
        {sections.map((section) => (
          <div
            key={section.key}
            className="erp-role-navigation-preview__group"
            data-navigation-section={section.key}
          >
            <Text strong>{section.title}</Text>
            <div className="erp-role-navigation-preview__items">
              {section.items.map((item, index) => (
                <Tag key={item.path}>
                  {index + 1}. {item.label}
                </Tag>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function DataScopeOverview({
  mode,
  warehouseIds,
  warehouseOptions,
  disabled,
  onModeChange,
  onWarehouseIdsChange,
}) {
  const modeID = useId()
  const warehousesID = useId()
  const missing = mode === 'ASSIGNED' && warehouseIds.length === 0
  return (
    <>
      <BusinessForm layout="vertical" className="erp-business-action-form">
        <Form.Item label="仓库范围" htmlFor={modeID} className="erp-role-scope-mode">
          <Select
            id={modeID}
            allowClear={false /* 不可清空：授权必须明确全部、指定或禁止仓库，空值不能代表任何权限范围。 */}
            aria-label="仓库范围模式"
            placeholder="仓库范围模式"
            value={mode}
            disabled={disabled}
            options={warehouseScopeModes}
            onChange={onModeChange}
          />
        </Form.Item>
        {mode === 'ASSIGNED' && (
          <Form.Item
            label="允许的仓库"
            htmlFor={warehousesID}
            className="erp-role-scope-warehouses"
            required
            validateStatus={missing ? 'error' : undefined}
            help={missing ? <span role="alert">请选择至少一个允许的仓库</span> : undefined}
          >
            <Select
              id={warehousesID}
              aria-label="允许的仓库"
              aria-invalid={missing}
              mode="multiple"
              maxTagCount="responsive"
              value={warehouseIds}
              disabled={disabled}
              placeholder="请选择仓库"
              options={warehouseOptions}
              onChange={onWarehouseIdsChange}
            />
          </Form.Item>
        )}
      </BusinessForm>
      <Text type="secondary">
        仓库范围内的操作仍需相应权限。{disabled ? '当前设置只读。' : '关闭后保留草稿，保存岗位设置后生效。'}
      </Text>
    </>
  )
}

function SensitiveFieldOverview({ permissionKeys = [], onLocate, permissionDetailMap }) {
  const selected = new Set(normalizeStringList(permissionKeys))
  const groups = [
    [
      PermissionCode.FIELD_PARTY_PRIVATE_READ,
      '客商隐私',
      '电话、地址、税号和账户',
    ],
    [
      PermissionCode.FIELD_SALES_COMMERCIAL_READ,
      '销售商业',
      '销售单价、折扣和金额',
    ],
    [
      PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ,
      '采购商业',
      '采购与委外单价、折扣和金额',
    ],
    [
      PermissionCode.FIELD_FINANCE_SETTLEMENT_READ,
      '财务结算',
      '应收、应付、发票、核销和结算账户',
    ],
  ]
  const columns = [
    {
      title: '字段范围',
      dataIndex: 'label',
      render: (label, row) => <BusinessCellStack primary={label} secondary={row.description} />,
    },
    {
      title: '查看权限',
      dataIndex: 'key',
      width: 104,
      render: (key) => (
        <Tag color={selected.has(key) ? 'green' : 'default'}>
          {selected.has(key) ? '允许查看' : '不可查看'}
        </Tag>
      ),
    },
  ]
  if (onLocate) {
    columns.push({
      title: '操作',
      key: 'locate',
      width: 78,
      align: 'center',
      render: (_, { key, label }) => permissionDetailMap.has(key) && (
        <Button size="small" onClick={() => onLocate(key)} aria-label={`定位${label}字段`}>
          定位
        </Button>
      ),
    })
  }
  return (
    <>
      <Paragraph type="secondary" className="erp-business-inline-note">
        电话、地址、单价、金额和结算资料由独立权限控制，在岗位设置中可单独调整。
      </Paragraph>
      <Table
        size="small"
        rowKey="key"
        pagination={false}
        tableLayout="fixed"
        columns={columns}
        dataSource={groups.map(([key, label, description]) => ({ key, label, description }))}
      />
    </>
  )
}

export {
  PermissionImpactMap,
  EffectiveRoleAccessOverview,
  NavigationPlacementOverview,
  DataScopeOverview,
  SensitiveFieldOverview,
}

const { Paragraph, Text } = Typography
