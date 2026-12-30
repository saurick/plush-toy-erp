import React from 'react'
import { PrintWorkspaceToolSection } from './PrintWorkspaceShell.jsx'
import {
  getPrintToolbarButtonClassName,
  PrintToolButton,
} from './PrintWorkspaceTools.jsx'

export default function PrintCellToolsSection({
  feedback,
  cellSelectionMode,
  canApplyMerge,
  canSplitMerge,
  onToggleSelection,
  onApplyMerge,
  onSplitMerge,
}) {
  const mergeReason = cellSelectionMode ? '请框选多个相邻单元格' : '请先开启选区模式'
  const splitReason = cellSelectionMode ? '当前未选中已合并单元格' : '请先开启选区模式'
  return (
    <PrintWorkspaceToolSection title="单元格" tool="cells" feedback={feedback}>
      <div className="erp-print-shell__toolbar-group">
        <PrintToolButton
          icon="cells"
          wide
          className={getPrintToolbarButtonClassName({
            active: cellSelectionMode,
          })}
          onClick={onToggleSelection}
        >
          {cellSelectionMode ? '返回编辑' : '选择单元格'}
        </PrintToolButton>
        <PrintToolButton
          icon="merge"
          className={getPrintToolbarButtonClassName()}
          onClick={onApplyMerge}
          disabled={!canApplyMerge}
          disabledReason={mergeReason}
        >
          合并选区
        </PrintToolButton>
        <PrintToolButton
          icon="split"
          className={getPrintToolbarButtonClassName()}
          onClick={onSplitMerge}
          disabled={!canSplitMerge}
          disabledReason={splitReason}
        >
          拆分当前
        </PrintToolButton>
      </div>
      {!cellSelectionMode ? <small>合并或拆分前，{mergeReason}</small> : (
        <>
          {!canApplyMerge && <small>合并选区：{mergeReason}</small>}
          {!canSplitMerge && <small>拆分当前：{splitReason}</small>}
        </>
      )}
    </PrintWorkspaceToolSection>
  )
}
