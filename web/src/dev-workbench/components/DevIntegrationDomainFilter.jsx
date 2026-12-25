import React, { useId, useRef, useState } from 'react'
import { CheckOutlined } from '@ant-design/icons'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import FilterField from '@/common/components/navigation/FilterField.jsx'
import AnchoredControlPopover, { FilterPopoverButton } from '@/common/components/overlay/AnchoredControlPopover.jsx'
import BusinessFilterPopoverContent from '@/erp/components/business-list/BusinessFilterPopoverContent.jsx'

export default function DevIntegrationDomainFilter({ groups, value, onChange }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const selected = groups.flatMap((group) => group.options).find((option) => option.value === value)
  const dismiss = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const choose = (domain) => {
    if (domain !== value) onChange(domain)
    dismiss()
  }

  return (
    <>
      <AnchoredControlPopover
        trigger="click"
        placement="bottomLeft"
        classNames={{ root: 'erp-business-filter-popover' }}
        open={open}
        onOpenChange={setOpen}
        afterOpenChange={(visible) => {
          if (visible && (document.activeElement === triggerRef.current || document.activeElement === document.body)) {
            panelRef.current?.focus({ preventScroll: true })
          }
        }}
        destroyOnHidden
        content={(
          <BusinessFilterPopoverContent
            id={panelId}
            label="领域筛选"
            open={open}
            triggerRef={triggerRef}
            panelRef={panelRef}
            onClear={() => onChange('')}
            clearDisabled={!value}
            onDismiss={dismiss}
          >
            {groups.map(({ key, title, options }) => (
              <FilterField key={key} label={title}>
                <div className="erp-filter-chip-group" role="group" aria-label={title}>
                  {options.map((option) => (
                    <FilterChip
                      key={option.value}
                      selected={option.value === value}
                      onClick={() => choose(option.value)}
                    >
                      {option.label}
                      {option.value === value && <CheckOutlined aria-hidden="true" />}
                    </FilterChip>
                  ))}
                </div>
              </FilterField>
            ))}
          </BusinessFilterPopoverContent>
        )}
      >
        <FilterPopoverButton
          ref={triggerRef}
          count={value ? 1 : 0}
          aria-label="筛选业务域"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
        />
      </AnchoredControlPopover>
      {value && (
        <FilterChip selected removable aria-label="移除领域筛选" onClick={() => choose('')}>
          {selected?.label || '未知领域'}
        </FilterChip>
      )}
    </>
  )
}
