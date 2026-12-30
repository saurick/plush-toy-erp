import React, { useId, useRef, useState } from 'react'
import { Button, Space, Tooltip } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import AnchoredControlPopover, { FilterPopoverButton } from '@/common/components/overlay/AnchoredControlPopover.jsx'
import BusinessFilterPopoverContent from './BusinessFilterPopoverContent.jsx'

export default function BusinessFilterPopover({ open: controlledOpen, onOpenChange, count = 0, activeLabel, onClear, children }) {
  const hasClearFilters = typeof onClear === 'function'
  const hasActiveFilters = count > 0
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = (next) => {
    if (controlledOpen === undefined) setInternalOpen(next)
    onOpenChange?.(next)
  }
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const panelId = useId()
  const dismiss = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  // 面板对齐整组右缘，清空按钮出现时仍保持原位。
  return (
    <AnchoredControlPopover
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      classNames={{ root: 'erp-business-filter-popover' }}
      afterOpenChange={(open) => {
        // 展开动画结束时，保留已进入输入框的焦点。
        if (
          open &&
          (document.activeElement === triggerRef.current ||
            document.activeElement === document.body)
        ) {
          panelRef.current?.focus({ preventScroll: true })
        }
      }}
      content={
        <BusinessFilterPopoverContent
          id={panelId}
          panelRef={panelRef}
          triggerRef={triggerRef}
          open={open}
          onDismiss={dismiss}
          onClear={onClear}
          clearDisabled={!hasActiveFilters}
        >
          {children}
        </BusinessFilterPopoverContent>
      }
    >
      <div className="erp-business-filter-trigger-anchor">
        <Space.Compact className="erp-business-filter-trigger-group" role="group" aria-label="筛选操作">
          <FilterPopoverButton
            ref={triggerRef}
            count={count}
            title={hasActiveFilters ? activeLabel || undefined : undefined}
            aria-label={hasActiveFilters ? `筛选${activeLabel ? `，${activeLabel}` : ''}，已应用 ${count} 项` : '筛选'}
            aria-controls={open ? panelId : undefined}
            aria-expanded={open}
          />
          {hasActiveFilters && hasClearFilters ? (
            <Tooltip title="清空计入筛选数量的条件，保留搜索词">
              <Button
                className="erp-business-filter-clear"
                aria-label="清空筛选"
                icon={<CloseOutlined aria-hidden />}
                onClick={(event) => {
                  event.stopPropagation()
                  onClear()
                  dismiss()
                }}
              />
            </Tooltip>
          ) : null}
        </Space.Compact>
      </div>
    </AnchoredControlPopover>
  )
}
