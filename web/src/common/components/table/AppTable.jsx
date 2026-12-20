import React, { createContext, useCallback, useContext, useImperativeHandle, useMemo, useRef } from 'react'
import { Table } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { normalizeTableColumns, resolveTableColumnSizing } from './tableColumns.mjs'
import TableScrollControls from './TableScrollControls.jsx'
import { useAppPagination } from '../pagination/AppPagination'
import './app-table.css'

export const TABLE_SELECTION_COLUMN_WIDTH = 52
const DeclaredColumnWidthsContext = createContext(false)

function MeasuredHeaderTable({ style, children, ...props }) {
  const useDeclaredWidths = useContext(DeclaredColumnWidthsContext)
  const header = useDeclaredWidths ? React.Children.map(children, (child) => {
    if (!React.isValidElement(child)) return child
    const { columns, colWidths } = child.props
    if (!Array.isArray(colWidths) || !Array.isArray(columns)) return child
    // Fixed-layout bodies with a width budget already define their columns.
    // The header uses the same declarations, including the flexible column.
    return React.cloneElement(child, {
      colWidths: colWidths.map((measured, index) => {
        const column = columns[index]
        return column && !column.scrollbar ? column.width : measured
      }),
    })
  }) : children
  return <table data-table-lines="fixed" {...props} style={{ ...style, tableLayout: 'fixed' }}>{header}</table>
}

const AppTable = React.forwardRef(
  (
    { columns, className = '', locale, components, onRow, rowSelection, style, scrollToolbar = false, scrollControlsOnEmpty = false, ...props },
    ref
  ) => {
    const tableRef = useRef(null)
    const getRowProps = useCallback((record, index) => {
      const row = onRow(record, index)
      return row?.onClick || row?.onDoubleClick ? { ...row, 'data-row-action': true } : row
    }, [onRow])
    const loading = typeof props.loading === 'object' ? props.loading?.spinning === true : Boolean(props.loading)
    const pagination = useAppPagination(props.pagination)
    const hasRowSelection = Boolean(rowSelection)
    useImperativeHandle(ref, () => tableRef.current)
    const sizing = useMemo(
      () => hasRowSelection ? resolveTableColumnSizing(columns, {
        controlsWidth: TABLE_SELECTION_COLUMN_WIDTH + (props.expandable?.columnWidth || 0),
        scrollX: props.scroll?.x,
      }) : null,
      [columns, hasRowSelection, props.scroll?.x, props.expandable?.columnWidth]
    )
    const alignedColumns = useMemo(
      () => normalizeTableColumns(columns, { hasRowSelection, sizing }),
      [columns, hasRowSelection, sizing]
    )
    const useDeclaredWidths = Boolean(sizing) && props.tableLayout !== 'auto' && typeof components?.body !== 'function'
    // 固定布局不采用列 minWidth，横向滚动至少保留完整列宽预算。
    const scroll = useMemo(
      () => sizing ? { ...props.scroll, x: sizing.scrollX } : props.scroll,
      [sizing, props.scroll]
    )
    const selection = useMemo(
      () => rowSelection && { ...rowSelection, columnWidth: TABLE_SELECTION_COLUMN_WIDTH },
      [rowSelection]
    )
    const tableComponents = useMemo(() => ({
      ...components,
      header: { table: MeasuredHeaderTable, ...components?.header },
    }), [components])
    // Ant replaces its body scroller when the sticky header is enabled or disabled.
    const stickyHeader = Boolean(props.sticky)
    const scrollRevision = useMemo(
      () => [
        alignedColumns,
        props.dataSource,
        props.loading,
        scroll,
        props.pagination,
        props.tableLayout,
        stickyHeader,
      ],
      [
        alignedColumns,
        props.dataSource,
        props.loading,
        scroll,
        props.pagination,
        props.tableLayout,
        stickyHeader,
      ]
    )
    return (
      <DeclaredColumnWidthsContext.Provider value={useDeclaredWidths}>
        <Table
          {...props}
          onRow={onRow && getRowProps}
          pagination={pagination}
          ref={tableRef}
          className={`app-table${sizing?.growth ? ' app-table--column-grow' : ''} ${className}`.trim()}
          columns={alignedColumns}
          rowSelection={selection}
          scroll={scroll}
          style={{ ...style, '--app-table-selection-column-width': `${TABLE_SELECTION_COLUMN_WIDTH}px` }}
          components={tableComponents}
          locale={{
            ...locale,
            emptyText: loading ? null : typeof locale?.emptyText === 'string'
              ? <Empty description={locale.emptyText} />
              : locale?.emptyText === undefined ? <Empty /> : locale.emptyText,
          }}
        />
        <TableScrollControls
          tableRef={tableRef}
          revision={scrollRevision}
          loading={props.loading}
          hasRows={Boolean(props.dataSource?.length)}
          useToolbar={scrollToolbar}
          allowEmpty={scrollControlsOnEmpty}
        />
      </DeclaredColumnWidthsContext.Provider>
    )
  }
)

AppTable.displayName = 'AppTable'
AppTable.Summary = Table.Summary

export default AppTable
