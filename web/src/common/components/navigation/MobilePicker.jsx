import React, { useRef } from 'react'
import { CheckCircleFilled, CloseOutlined } from '@ant-design/icons'
import Drawer from '@/common/components/drawer/AppDrawer'
import './mobileMenu.css'

export default function MobilePicker({ title, open, options, value, onChange, onClose, optionIcon }) {
  const selected = useRef(null)
  return (
    <Drawer
      title={title}
      open={open}
      placement="bottom"
      height="auto"
      destroyOnHidden
      onClose={onClose}
      afterOpenChange={(visible) => {
        if (!visible) return
        selected.current?.focus({ preventScroll: true })
        selected.current?.scrollIntoView({ block: 'nearest' })
      }}
      classNames={{ header: 'mobile-picker-header' }}
      closeIcon={false}
      extra={<button type="button" className="mobile-picker-close" aria-label="关闭" onClick={onClose}><CloseOutlined /></button>}
      styles={{
        wrapper: { maxWidth: 560, marginInline: 'auto' },
        content: { maxHeight: '80dvh', borderRadius: '20px 20px 0 0' },
        header: { textAlign: 'center', padding: '14px 8px 3px 52px' },
        body: { padding: '6px 12px max(12px, env(safe-area-inset-bottom))', overscrollBehavior: 'contain' },
      }}
    >
      {options.map((item) => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            ref={active ? selected : undefined}
            type="button"
            className="mobile-picker-option"
            aria-pressed={active}
            disabled={item.disabled}
            onClick={() => active ? onClose() : onChange(item.value)}
          >
            {optionIcon?.(item)}
            {item.label}
            {active && <CheckCircleFilled aria-hidden="true" />}
          </button>
        )
      })}
    </Drawer>
  )
}
