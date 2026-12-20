import React from 'react'
import SupplementalHelp from '../help/SupplementalHelp'
import './erpAppearanceHelp.css'

const helpText = {
  density: {
    label: '表格密度',
    note: '紧凑减少行高和留白，同屏可显示更多记录。',
    comparison: <><TableExample caption="标准" /><TableExample caption="紧凑" compact /></>,
  },
  lines: {
    label: '表格线条',
    note: '网格给列表和桌面编辑明细加列线；卡片、打印和固定版式保持原样。',
    comparison: <><TableExample caption="简洁" /><TableExample caption="网格" grid /></>,
  },
  display: {
    label: '单据分区导航',
    note: '适用于有分区导航的编辑页、编辑弹窗和查看详情。目录连续显示各分区，宽窗在左侧，窄窗在顶部跳转。页签一次显示一个分区。简短的表单直接显示正文。',
    comparison: <><FormExample /><FormExample tabs /></>,
  },
  listOperationLayout: {
    label: '列表操作区',
    note: '滚动时操作区和表头都吸顶。选择侧栏后，窄窗或短窗暂用顶部，空间恢复后自动切回侧栏。',
    placement: 'top',
    comparison: <><ListOperationExample /><ListOperationExample side /></>,
  },
}

function TableExample({ caption, compact = false, grid = false }) {
  return (
    <figure className="erp-appearance-help-example">
      <figcaption>{caption}</figcaption>
      <table
        data-table-lines="fixed"
        className={`erp-appearance-help-table${compact ? ' erp-appearance-help-table--compact' : ''}${grid ? ' erp-appearance-help-table--grid' : ''}`}
        aria-label={`${caption}效果示意`}
      >
        <thead><tr><th>单号</th><th>状态</th></tr></thead>
        <tbody>
          <tr><td>PO-01</td><td>待收货</td></tr>
          <tr><td>PO-02</td><td>待收货</td></tr>
          <tr><td>PO-03</td><td>已完成</td></tr>
        </tbody>
      </table>
    </figure>
  )
}

function FormExample({ tabs = false }) {
  return (
    <figure className="erp-appearance-help-example">
      <figcaption>{tabs ? '页签' : '目录'}</figcaption>
      <div
        className={`erp-appearance-help-editor${tabs ? '' : ' erp-appearance-help-editor--directory'}`}
        role="img"
        aria-label={tabs ? '顶部页签切换，一次展示一个分区' : '左侧目录定位，右侧展示全部分区'}
      >
        {tabs ? (
          <div className="erp-appearance-help-tabs"><span>基本</span><b>明细</b><span>交付</span></div>
        ) : (
          <aside><span>基本</span><span>明细</span><span>交付</span></aside>
        )}
        <div className="erp-appearance-help-sections">
          {(tabs ? ['采购明细'] : ['基本信息', '采购明细', '交付信息']).map((label) => (
            <div key={label}>
              {label}
              <div className="erp-appearance-help-placeholder" />
              {tabs ? <><div className="erp-appearance-help-placeholder" /><div className="erp-appearance-help-placeholder" /></> : null}
            </div>
          ))}
        </div>
      </div>
    </figure>
  )
}

function ListOperationExample({ side = false }) {
  return (
    <figure className="erp-appearance-help-example">
      <figcaption>{side ? '侧栏操作区' : '顶部操作区'}</figcaption>
      <div
        className={`erp-appearance-help-list${side ? ' erp-appearance-help-list--side' : ''}`}
        role="img"
        aria-label={side ? '操作区在表格左侧，操作区和表头分别吸顶，记录上下滚动' : '操作区在表格上方，表头紧接操作区一起吸顶，记录上下滚动'}
      >
        <div className="erp-appearance-help-list__operations">操作区</div>
        <div className="erp-appearance-help-list__results">
          <div className="erp-appearance-help-list__header">表头</div>
          <div className="erp-appearance-help-list__body"><span>记录滚动 ↕</span></div>
        </div>
      </div>
    </figure>
  )
}

export function ERPAppearanceHelpContent({ kind }) {
  const { comparison, note } = helpText[kind]
  return (
    <>
      <div className="erp-appearance-help-compare">{comparison}</div>
      <p className="erp-appearance-help-note">{note}</p>
    </>
  )
}

export default function ERPAppearanceHelp({ kind, open, onOpenChange, triggerGroupRef }) {
  const { label, placement = 'rightTop' } = helpText[kind]
  return (
    <SupplementalHelp
      label={label}
      title={label}
      width={380}
      open={open}
      onOpenChange={onOpenChange}
      placement={placement}
      triggerGroupRef={triggerGroupRef}
      className="erp-appearance-help-trigger"
      popoverClassName="erp-appearance-help-popover"
      contentClassName="erp-appearance-help-content"
      content={<ERPAppearanceHelpContent kind={kind} />}
    />
  )
}
