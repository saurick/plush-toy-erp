import React, { useRef } from 'react'
import { CheckCircleFilled } from '@ant-design/icons'
import MobileBottomSheet from '../overlay/MobileBottomSheet.jsx'
import './mobileMenu.css'

export default function MobilePicker({ title, open, options, value, onChange, onClose, optionIcon, focusTriggerAfterClose }) {
  const selected = useRef(null)
  return (
    <MobileBottomSheet
      title={title}
      open={open}
      focusTriggerAfterClose={focusTriggerAfterClose}
      onClose={onClose}
      afterOpenChange={(visible) => {
        if (!visible) return
        selected.current?.focus({ preventScroll: true })
        selected.current?.scrollIntoView({ block: 'nearest' })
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
    </MobileBottomSheet>
  )
}
