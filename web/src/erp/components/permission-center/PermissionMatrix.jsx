import React from 'react'
import { Typography } from 'antd'
import { AppMatrixTable } from '@/common/components/table/AppReadTable.jsx'
import { PERMISSION_MATRIX_COLUMNS } from '../../utils/permissionMatrix.mjs'

const { Text } = Typography

export default function PermissionMatrix({
  visibleGroups,
  location,
  filtered,
  changes,
  renderBatch,
  renderPermission,
}) {
  return (
    <AppMatrixTable
      className="erp-permission-matrix"
      aria-label="岗位功能权限"
    >
      <colgroup>
        <col className="erp-permission-matrix__object-column" />
        {PERMISSION_MATRIX_COLUMNS.map((column) => (
          <col
            key={column.key}
            className={
              column.key === 'other'
                ? ''
                : 'erp-permission-matrix__action-column'
            }
          />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">业务对象</th>
          {PERMISSION_MATRIX_COLUMNS.map((column) => (
            <th scope="col" key={column.key}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      {visibleGroups.map((section) => {
        const active = section.key === location.group?.key
        return (
          <tbody
            className="erp-permission-checklist__section"
            data-permission-module={section.key}
            data-current={active}
            key={section.key}
          >
            <tr className="erp-permission-matrix__group">
              <td colSpan={5}>
                <div className="erp-permission-checklist__header">
                  <span className="erp-permission-checklist__title">
                    <Text strong>{section.title}</Text>
                    <Text type="secondary">
                      {filtered
                        ? `显示 ${section.items.length}/${section.allItems.length}，已选 ${section.selected}`
                        : `${section.selected}/${section.allItems.length}`}
                    </Text>
                  </span>
                  {renderBatch(section.items, section.title)}
                </div>
              </td>
            </tr>
            {section.key === 'field' ? (
              <tr>
                <td colSpan={5}>
                  <div className="erp-permission-field-list">
                    {section.items.map((item) => renderPermission(item))}
                  </div>
                </td>
              </tr>
            ) : (
              section.rows.map((row) => (
                <tr
                  key={row.key}
                  className="erp-permission-matrix__row"
                  data-changed={row.items.some((item) => changes.has(item.key))}
                  data-permission-resource={row.key}
                >
                  <th scope="row">{row.label}</th>
                  {PERMISSION_MATRIX_COLUMNS.map((column) => (
                    <td
                      key={column.key}
                      data-label={column.label}
                      data-empty={row.cells[column.key].length === 0}
                      data-filtered={
                        row.cells[column.key].length === 0 &&
                        row.availableColumns.includes(column.key)
                      }
                    >
                      {row.cells[column.key].length > 0 ? (
                        <div
                          className={`erp-permission-list erp-permission-list--${column.key}`}
                        >
                          {row.cells[column.key].map((item) =>
                            renderPermission(item, column.key !== 'other')
                          )}
                        </div>
                      ) : (
                        <span
                          className="erp-permission-matrix__empty"
                          aria-label={
                            row.availableColumns.includes(column.key)
                              ? '当前筛选已隐藏该操作'
                              : '无此项权限'
                          }
                          title={
                            row.availableColumns.includes(column.key)
                              ? '当前筛选已隐藏该操作'
                              : '无此项权限'
                          }
                        >
                          {row.availableColumns.includes(column.key)
                            ? '…'
                            : '—'}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        )
      })}
    </AppMatrixTable>
  )
}
