import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { DownOutlined, DownloadOutlined, SettingOutlined, TableOutlined } from '@ant-design/icons'
import { Dropdown, Tooltip } from 'antd'
import { businessExportDisabledReason } from '../../utils/businessExportAvailability.mjs'
import DetailWorkbookModal from './DetailWorkbookModal.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { message } from '@/common/utils/antdApp'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { setERPColumnOrder } from '@/common/api/erpPreferenceApi.mjs'
import { applyEffectiveFieldPolicyFlags } from '../../utils/adminProfileSync.mjs'
import {
  applyModuleColumnOrder,
  applyModuleColumnVisibility,
  buildModuleColumnSettings,
  resolveModuleHiddenColumns,
  sanitizeModuleColumnOrder,
} from '../../utils/moduleTableColumns.mjs'
import { businessWorkbookBlob } from '../../utils/businessWorkbook.mjs'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import { ToolbarButton } from './BusinessListLayout.jsx'
import {
  ColumnOrderModal,
  getColumnDisplayLabel,
  getColumnLabel,
} from './ColumnOrderModal.jsx'

function getColumnRawValue(row, column = {}) {
  if (typeof column.exportValue === 'function') {
    return column.exportValue(row)
  }
  const { dataIndex } = column
  if (Array.isArray(dataIndex)) {
    return dataIndex.reduce((current, key) => current?.[key], row)
  }
  if (typeof dataIndex === 'string' && dataIndex.includes('.')) {
    return dataIndex.split('.').reduce((current, key) => current?.[key], row)
  }
  return dataIndex ? row?.[dataIndex] : ''
}

export function businessListExportColumns(columns) {
  return (Array.isArray(columns) ? columns : []).filter(
    (column) => column && column.exportable !== false && !column.hiddenByEffectiveFieldPolicy
  )
}

export async function downloadBusinessList({ filename, columns, rows, current }) {
  const owner = getToken(AUTH_SCOPE.ADMIN)
  const exportColumns = businessListExportColumns(columns)
  const header = exportColumns.map((column) => getColumnLabel(column))
  const body = (Array.isArray(rows) ? rows : []).map((row) =>
    exportColumns.map((column) => getColumnRawValue(row, column))
  )
  const blob = await businessWorkbookBlob([{ name: '筛选结果', headers: header, rows: body }])
  if (!current() || owner !== getToken(AUTH_SCOPE.ADMIN)) return false
  downloadBlob(blob, `${filename}.xlsx`)
  return true
}

export function useBusinessColumnOrder({
  adminProfile,
  moduleKey,
  moduleTitle,
  columns,
}) {
  const outletContext = useBusinessPageContext()
  const scopeKey = `${adminProfile?.id || adminProfile?.user_id || ''}:${moduleKey}`
  const [savedSettings, setSavedSettings] = useState(null)
  const [panelScope, setPanelScope] = useState(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const currentScopeRef = useRef(scopeKey)
  currentScopeRef.current = scopeKey
  useEffect(() => {
    currentScopeRef.current = scopeKey
    return () => {
      currentScopeRef.current = null
    }
  }, [scopeKey])

  const normalizedColumns = useMemo(() => {
    const next = (Array.isArray(columns) ? columns : []).map((column) => ({
      ...column,
    }))
    applyEffectiveFieldPolicyFlags({ adminProfile, moduleKey, columns: next })
    return next
  }, [adminProfile, columns, moduleKey])
  const preferences =
    savedSettings?.scopeKey === scopeKey
      ? savedSettings.preferences
      : adminProfile?.erp_preferences
  // 保留原列位置，避免仅导出的字段让后面的无显式键列丢失已保存设置。
  const effectiveOrder = useMemo(
    () =>
      sanitizeModuleColumnOrder(
        preferences?.column_orders?.[moduleKey],
        normalizedColumns
      ),
    [moduleKey, normalizedColumns, preferences]
  )
  const hiddenColumns = useMemo(
    () =>
      resolveModuleHiddenColumns(
        preferences?.column_orders?.[moduleKey],
        preferences?.hidden_columns?.[moduleKey],
        normalizedColumns
      ),
    [moduleKey, normalizedColumns, preferences]
  )
  const visibleColumns = useMemo(
    () => applyModuleColumnOrder(normalizedColumns, effectiveOrder),
    [effectiveOrder, normalizedColumns]
  )
  const exportColumns = useMemo(
    () => [
      ...visibleColumns,
      ...normalizedColumns.filter(
        (column) =>
          column?.hidden === true &&
          column?.hiddenByEffectiveFieldPolicy !== true
      ),
    ],
    [normalizedColumns, visibleColumns]
  )

  const persistColumnOrder = useCallback(
    async (nextOrder, nextHidden = hiddenColumns) => {
      if (savingRef.current) return false
      const { order, hidden_columns: hidden } = buildModuleColumnSettings(
        nextOrder,
        nextHidden,
        normalizedColumns
      )
      savingRef.current = true
      setSaving(true)
      const saveToken = getToken(AUTH_SCOPE.ADMIN)
      try {
        const erpPreferences = await setERPColumnOrder({
          module_key: moduleKey,
          order,
          hidden_columns: hidden,
        })
        if (currentScopeRef.current !== scopeKey || getToken(AUTH_SCOPE.ADMIN) !== saveToken) return false
        setSavedSettings({ scopeKey, preferences: erpPreferences })
        outletContext?.updateAdminERPPreferences?.(erpPreferences)
        message.success(
          order.length || hidden.length ? '列设置已保存' : '列设置已恢复默认'
        )
        return true
      } catch (error) {
        if (currentScopeRef.current === scopeKey) {
          message.error(getActionErrorMessage(error, '保存列设置'))
        }
        return false
      } finally {
        savingRef.current = false
        setSaving(false)
      }
    },
    [hiddenColumns, moduleKey, normalizedColumns, outletContext, scopeKey]
  )

  const tableColumns = useMemo(() => {
    const displayed = new Set(
      applyModuleColumnVisibility(normalizedColumns, hiddenColumns)
    )
    return visibleColumns
      .filter((column) => displayed.has(column))
      .map((column) => ({
        ...column,
        exportTitle: getColumnLabel(column),
        title: (
          <span className="erp-module-column-header-text">
            {React.isValidElement(column.title)
              ? column.title
              : getColumnDisplayLabel(column)}
          </span>
        ),
      }))
  }, [hiddenColumns, normalizedColumns, visibleColumns])

  return {
    effectiveOrder,
    exportColumns,
    saving,
    visibleColumns,
    tableColumns,
    openColumnOrder: () => setPanelScope(scopeKey),
    columnOrderModal: (
      <ColumnOrderModal
        key={scopeKey}
        open={panelScope === scopeKey}
        columns={normalizedColumns}
        order={effectiveOrder}
        hiddenColumns={hiddenColumns}
        saving={saving}
        moduleTitle={moduleTitle}
        onChange={persistColumnOrder}
        onClose={() => setPanelScope(null)}
      />
    ),
  }
}

export function BusinessListToolbarActions({
  dialogItems = [],
  exportItems = [],
  onExport,
  showExport = true,
  exportDisabled = false,
  exportState,
  exportDisabledReason = '',
  onOpenColumnOrder,
  columnOrderDisabled = false,
  columnOrderDisabledReason = '',
}) {
  const triggerRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [workbook, setWorkbook] = useState(null)
  const profile = useBusinessPageContext()?.adminProfile
  const activeItem = exportItems.find((item) => item.key === workbook?.key)
  const normalizedExportReason = businessExportDisabledReason(exportState) ||
    exportDisabledReason || businessExportDisabledReason({ empty: exportDisabled })
  const cannotExport = exportDisabled || Boolean(normalizedExportReason)
  const available = Boolean(workbook && showExport && !cannotExport && activeItem?.load &&
    activeItem.source === workbook.source && (activeItem.scope || '当前筛选 · 全部分页') === workbook.scope &&
    profile === workbook.profile)
  useEffect(() => {
    if (workbook && !available) setWorkbook(null)
  }, [workbook, available])
  const normalizedColumnReason =
    columnOrderDisabledReason ||
    (columnOrderDisabled ? '当前列表暂不支持列设置' : '')
  const openDialog = (onOpen) => {
    // 弹窗关闭时将焦点交还给仍在页面上的工具按钮。
    triggerRef.current?.focus({ preventScroll: true })
    onOpen?.()
  }
  const items = [
    ...dialogItems.map((item) => ({ ...item, onClick: () => openDialog(item.onClick) })),
    ...(showExport ? [{
      key: 'export',
      icon: <DownloadOutlined />,
      label: <Tooltip title={normalizedExportReason}><span>导出筛选结果（Excel）</span></Tooltip>,
      title: normalizedExportReason,
      disabled: cannotExport || !onExport,
      onClick: onExport,
    }] : []),
    ...(showExport ? exportItems.map((item) => ({
      key: item.key,
      label: <Tooltip title={normalizedExportReason}><span>{item.label}</span></Tooltip>,
      icon: <DownloadOutlined />,
      disabled: cannotExport || item.disabled,
      title: normalizedExportReason,
      onClick: () => openDialog(item.load ? () => setWorkbook({
        ...item, profile, title: item.label, scope: item.scope || '当前筛选 · 全部分页',
      }) : item.onClick),
    })) : []),
    {
      key: 'columns',
      icon: <SettingOutlined />,
      label: <Tooltip title={normalizedColumnReason}><span>列设置</span></Tooltip>,
      title: normalizedColumnReason,
      disabled: columnOrderDisabled || !onOpenColumnOrder,
      onClick: () => openDialog(onOpenColumnOrder),
    },
  ]

  return (
    <>
      <Dropdown trigger={['click']} open={open} onOpenChange={(next, info) => setOpen(info.source === 'menu' ? false : next)} menu={{ items }}>
        <ToolbarButton ref={triggerRef} icon={<TableOutlined />} aria-label="表格工具" aria-haspopup="menu" aria-expanded={open}>
          表格工具 <DownOutlined />
        </ToolbarButton>
      </Dropdown>
      {available && <DetailWorkbookModal request={workbook} onClose={() => setWorkbook(null)} />}
    </>
  )
}
