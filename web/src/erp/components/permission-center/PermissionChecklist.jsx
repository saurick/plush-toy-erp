import { Button, Checkbox, Switch } from 'antd'

import React, { useImperativeHandle, useMemo, useState } from 'react'
import {
  ClearOutlined,
  DiffOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import { sensitiveFieldGroups } from './permissionCenterModel.mjs'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import PermissionMatrix from './PermissionMatrix.jsx'
import PermissionDirectory from './PermissionDirectory.jsx'
import PermissionObjectView from './PermissionObjectView.jsx'
import usePermissionLocation from './usePermissionLocation.js'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import {
  normalizeStringList,
  getPermissionLabel,
} from '../../utils/permissionCenterAccess.mjs'
import {
  getPermissionEntryMenu,
  menuRequirementsSatisfied,
} from '../../utils/permissionMenuProjection.mjs'
import { filterPermissionGroups } from '../../utils/permissionCenterSearch.mjs'

import {
  buildPermissionSections,
  isSensitivePermission,
} from '../../utils/permissionMatrix.mjs'

function describeMenuDependency(menu, permissionDetailMap) {
  const requiredAnyLabels = normalizeStringList(menu?.requiredAny).map(
    (permissionKey) => getPermissionLabel(permissionDetailMap, permissionKey)
  )
  const requiredAllLabels = normalizeStringList(menu?.requiredAll).map(
    (permissionKey) => getPermissionLabel(permissionDetailMap, permissionKey)
  )
  if (requiredAnyLabels.length > 0 && requiredAllLabels.length > 0) {
    return `需先开启：${requiredAnyLabels.join(' / ')}（任选一项），以及 ${requiredAllLabels.join('、')}`
  }
  if (requiredAnyLabels.length > 1) {
    return `需先开启：${requiredAnyLabels.join(' / ')}（任选一项）`
  }
  const labels = [...requiredAnyLabels, ...requiredAllLabels]
  return labels.length > 0 ? `需先开启：${labels.join('、')}` : ''
}

function describeMenuEntryCondition(menu, permissionDetailMap) {
  const requiredAnyLabels = normalizeStringList(menu?.requiredAny).map(
    (permissionKey) => getPermissionLabel(permissionDetailMap, permissionKey)
  )
  const requiredAllLabels = normalizeStringList(menu?.requiredAll).map(
    (permissionKey) => getPermissionLabel(permissionDetailMap, permissionKey)
  )
  const requirementCount = requiredAnyLabels.length + requiredAllLabels.length
  if (requirementCount <= 1) {
    return ''
  }
  const requiredAnyDescription =
    requiredAnyLabels.length > 1
      ? `${requiredAnyLabels.join(' / ')}（任选一项）`
      : requiredAnyLabels[0] || ''
  const descriptions = [
    requiredAnyDescription,
    requiredAllLabels.length > 0 ? requiredAllLabels.join('、') : '',
  ].filter(Boolean)
  return `入口条件：${descriptions.join('，并开启 ')}`
}

function getPermissionOtherMenuLabels(item = {}, primaryMenu = null) {
  return [
    ...new Set(
      (item.menuLinks || [])
        .filter((menu) => menu?.key && menu.key !== primaryMenu?.key)
        .map((menu) => menu.label)
        .filter(Boolean)
    ),
  ]
}

function describePermission({
  item,
  permissionKeys,
  permissionDetailMap,
  accessPageByKey,
  accessVerified,
  placementByPath,
}) {
  const entryMenu = getPermissionEntryMenu(item)
  const primaryMenu = entryMenu || item.menuLinks?.[0] || null
  const otherMenuLabels = getPermissionOtherMenuLabels(item, primaryMenu)
  const sensitive = isSensitivePermission(item)
  let summary = sensitive ? '页内操作 · 敏感操作' : '页内操作'
  let note = primaryMenu
    ? describeMenuDependency(primaryMenu, permissionDetailMap)
    : ''
  if (entryMenu) {
    const locallyVisible = menuRequirementsSatisfied(entryMenu, permissionKeys)
    const accessPage = accessPageByKey.get(entryMenu.key)
    const effective =
      accessVerified && locallyVisible && accessPage?.effective === true
    const placement = effective
      ? placementByPath.get(entryMenu.path) || '侧栏未显示'
      : ''
    summary = [
      '菜单入口',
      entryMenu.label +
        (!accessVerified
          ? '待核对'
          : effective
            ? placementByPath.has(entryMenu.path)
              ? '显示'
              : '可进入'
            : '不显示'),
      placement,
    ]
      .filter(Boolean)
      .join(' · ')
    note = describeMenuEntryCondition(entryMenu, permissionDetailMap)
  }
  const field = sensitiveFieldGroups.find((group) => group.key === item.key)
  const description = [
    field?.description,
    summary,
    note,
    otherMenuLabels.length ? `另影响：${otherMenuLabels.join('、')}` : '',
  ]
    .filter(Boolean)
    .join('；')
  return { description, entryMenu, sensitive, field }
}

function PermissionRow({ item, presentation, compact, change, linked }) {
  const { description, entryMenu, sensitive, field } = presentation
  return (
    <span
      className={`erp-permission-row__content${compact ? ' erp-permission-row__content--compact' : ''}`}
      data-menu-key={entryMenu?.key}
      data-permission-key={item.key}
      data-permission-kind={entryMenu ? 'menu' : 'action'}
      title={`${item.label}：${description}`}
    >
      <span className="erp-permission-row__label" title={item.label}>
        {item.label}
      </span>
      {field && (
        <span className="erp-permission-row__scope">{field.description}</span>
      )}
      {!compact && sensitive ? (
        <span className="erp-permission-row__note">
          <SafetyCertificateOutlined aria-hidden="true" /> 敏感操作
        </span>
      ) : null}
      {linked && !change && (
        <span
          className="erp-permission-row__change"
          title="自动联动后与已保存设置一致"
        >
          联动
        </span>
      )}
      {change ? (
        <span
          className="erp-permission-row__change"
          title={change.triggerKey ? '自动联动' : '本次调整'}
        >
          {change.triggerKey && !compact ? '自动' : ''}
          {change.added ? '新增' : '撤销'}
        </span>
      ) : null}
    </span>
  )
}

const filterOptions = [
  { key: 'selected', label: '只看已选' },
  {
    key: 'sensitive',
    label: '敏感操作',
    hint: '审批、冲销',
    help: (
      <div className="erp-permission-help">
        <span><strong>开关只筛选列表</strong>，不会授予或撤销权限。</span>
        <span><SafetyCertificateOutlined aria-hidden="true" /> 敏感操作包括审批、确认、冲销等，勾选对应功能才能授权。</span>
        <span>要核对本岗位能否查看单价、电话等资料，请点上方「查看敏感字段」。</span>
      </div>
    ),
  },
  {
    key: 'changed',
    label: '本次变更',
    hint: '仅未保存',
    help: (
      <div className="erp-permission-help">
        <span>只显示与已保存设置不同的功能。改回原值后，该项就会移出列表。</span>
        <span><strong>变更核对</strong> → 查看全部增减、联动原因和仓库范围，核对后再确认保存。</span>
        <span><strong>已保存</strong> → 操作审计日志 → 岗位设置变更</span>
      </div>
    ),
  },
]

export function PermissionChecklist({
  groups,
  children,
  navigation,
  locateRef,
  scopeDirty,
  popoverProps,
  lastEdit,
  changes,
  onReview,
  access,
  accessLoading,
  placementByPath,
  permissionDetailMap,
  value,
  allowed,
  onChange,
  disabled,
}) {
  const [mode, setMode] = useState('matrix')
  const objectMode = mode === 'object'
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState({})
  const selected = useMemo(() => new Set(value), [value])
  const filtered = Boolean(
    search.trim() || Object.values(filters).some(Boolean)
  )
  const sections = useMemo(
    () =>
      buildPermissionSections(
        groups,
        filterPermissionGroups(groups, search),
        selected,
        changes,
        filters
      ),
    [groups, search, selected, changes, filters]
  )
  const visibleGroups = sections.filter((section) => section.items.length)
  const location = usePermissionLocation(
    sections,
    objectMode,
    Boolean(navigation),
    search,
    filters
  )
  const clearFilters = () => {
    setSearch('')
    setFilters({})
  }
  useImperativeHandle(locateRef, () => (key) => {
    const section = groups.find((group) =>
      group.items.some((item) => item.key === key)
    )
    if (!section) return
    clearFilters()
    location.choose(section.key, undefined, key)
  })
  const accessPageByKey = useMemo(
    () => new Map((access?.pages || []).map((page) => [page.key, page])),
    [access]
  )
  const accessVerified = !accessLoading && access?.is_final === true
  if (navigation) {
    return (
      <>
        <div className="erp-permission-section erp-permission-section--roles" data-page-area="operations">{children}</div>
        <div className="erp-role-center-content" data-page-area="content">{navigation}</div>
      </>
    )
  }

  const added = [...changes.values()].filter((item) => item.added).length
  const linkedKeys = new Set(
    lastEdit?.filter((item) => item.triggerKey).map((item) => item.key)
  )
  const renderPermission = (item, compact = false) => {
    const presentation = describePermission({
      item,
      permissionKeys: value,
      permissionDetailMap,
      accessPageByKey,
      accessVerified,
      placementByPath,
    })
    return (
      <Checkbox
        key={item.key}
        className={`erp-permission-row${compact ? ' erp-permission-row--compact' : ''}`}
        aria-label={item.label}
        aria-description={presentation.description}
        title={`${item.label}：${presentation.description}`}
        checked={selected.has(item.key)}
        disabled={disabled || !allowed.has(item.key)}
        onChange={(event) =>
          onChange(
            event.target.checked
              ? [...value, item.key]
              : value.filter((key) => key !== item.key)
          )
        }
      >
        <PermissionRow
          item={item}
          presentation={presentation}
          compact={compact}
          change={changes.get(item.key)}
          linked={linkedKeys.has(item.key)}
        />
      </Checkbox>
    )
  }

  const renderBatch = (items, label) => {
    const keys = new Set(
      items.filter((item) => allowed.has(item.key)).map((item) => item.key)
    )
    const count = value.filter((key) => keys.has(key)).length
    const selectAll = filtered
      ? '全选结果'
      : objectMode
        ? '全选本对象'
        : '全选本组'
    const clear = filtered ? '清空结果' : '清空'
    const update = (checked) => {
      const remaining = value.filter((key) => !keys.has(key))
      onChange(
        checked ? [...remaining, ...keys] : remaining,
        `${label} · ${checked ? selectAll : clear}`
      )
    }
    return (
      <span className="erp-permission-checklist__actions">
        <Checkbox
          aria-label={`${label}${filtered ? '当前结果' : '全部功能'}`}
          checked={keys.size > 0 && count === keys.size}
          indeterminate={count > 0 && count < keys.size}
          disabled={disabled || !keys.size}
          onChange={(event) => update(event.target.checked)}
        >
          {selectAll}
        </Checkbox>
        <Button
          size="small"
          icon={<ClearOutlined aria-hidden="true" />}
          disabled={disabled || count === 0}
          onClick={() => update(false)}
        >
          {clear}
        </Button>
      </span>
    )
  }

  return (
    <>
      <div className="erp-permission-section erp-permission-section--roles" data-page-area="operations">
        {children}
        <div
          data-toolbar-surface=""
          className="erp-permission-checklist-toolbar"
          role="group"
          aria-label="筛选岗位功能"
        >
          <SlidingSegmented
            aria-label="岗位功能视角"
            hierarchy="secondary"
            className="erp-permission-view"
            value={mode}
            options={[
              { label: '分域矩阵', value: 'matrix' },
              { label: '对象联动', value: 'object' },
            ]}
            onChange={setMode}
          />
          <SearchInput
            className="erp-permission-checklist-search"
            aria-label="搜索功能或页面"
            placeholder="功能或页面"
            searchHint="可搜索：功能名称、业务域、页面"
            allowClear
            submitOnClear
            value={search}
            onSearch={setSearch}
          />
          <div className="erp-permission-checklist-filter">
            {filterOptions.map(({ key, label, hint, help }) => (
              <div className="erp-permission-filter-option" key={key}>
                <label>
                  <Switch
                    size="small"
                    aria-label={label}
                    aria-description={hint}
                    checked={Boolean(filters[key])}
                    onChange={(checked) =>
                      setFilters({ ...filters, [key]: checked })
                    }
                  />
                  <span>
                    {label}
                    {hint && <span className="erp-permission-filter-hint">{hint}</span>}
                  </span>
                </label>
                {help && (
                  <SupplementalHelp
                    label={label}
                    content={help}
                    placement="bottom"
                    {...popoverProps(key)}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="erp-permission-capability-toolbar">
            <div className="erp-permission-capability-summary" role="status">
              <span>
                已选 <strong>{selected.size}</strong>/{permissionDetailMap.size}{' '}
                项功能 · {groups.length} 个业务域
              </span>
              {filtered && (
                <span>
                  显示{' '}
                  {visibleGroups.reduce(
                    (n, group) => n + group.items.length,
                    0
                  )}{' '}
                  项
                </span>
              )}
            </div>
            {filtered && (
              <Button type="link" onClick={clearFilters}>
                清除筛选
              </Button>
            )}
            <ToolbarButton
              icon={<DiffOutlined aria-hidden="true" />}
              onClick={onReview}
            >
              {changes.size
                ? `新增 ${added} 项 · 撤销 ${changes.size - added} 项`
                : '变更核对'}
              {scopeDirty && ' · 范围已改'}
            </ToolbarButton>
          </div>
        </div>
      </div>
      <div className="erp-role-center-content erp-role-center-content--settings" data-page-area="content">
        <div className="erp-role-settings-workspace" data-view={mode}>
          <PermissionDirectory
            {...{ sections, selected, changes, location, objectMode }}
          />
          <div className="erp-role-policy-tab-content">
            <div
              className="erp-role-policy"
              aria-label="岗位功能设置"
              ref={location.contentRef}
              aria-busy={accessLoading}
            >
              {!visibleGroups.length ? (
                <Empty
                  description={
                    filters.changed && !changes.size
                      ? '暂无未保存的功能变更。已保存的调整请到「操作审计日志」查看。'
                      : filtered
                        ? '没有匹配的功能，请调整搜索或筛选条件'
                        : '暂无可配置功能'
                  }
                />
              ) : objectMode ? (
                <PermissionObjectView
                  group={location.group}
                  row={location.row}
                  {...{
                    selected,
                    permissionDetailMap,
                    accessPageByKey,
                    accessVerified,
                    renderPermission,
                    renderBatch,
                  }}
                />
              ) : (
                <TableScrollRegion className="erp-permission-checklist">
                  <PermissionMatrix
                    {...{
                      visibleGroups,
                      location,
                      filtered,
                      changes,
                      renderBatch,
                      renderPermission,
                    }}
                  />
                </TableScrollRegion>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
