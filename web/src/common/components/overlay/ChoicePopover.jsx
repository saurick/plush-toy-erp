import React, { useCallback, useId, useRef, useState } from 'react'
import { Button, ConfigProvider } from 'antd'
import { CloseOutlined, DownOutlined } from '@ant-design/icons'
import AnchoredControlPopover from '@/common/components/overlay/AnchoredControlPopover.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import './choicePopover.css'

export default function ChoicePopover({ kind, label, className, triggerRef, triggerId, renderControls, title, modeLabel, closeLabel, current, singleChoice = false, open: controlledOpen, onOpenChange, children }) {
  const { getPopupContainer } = React.useContext(ConfigProvider.ConfigContext)
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = (next) => {
    setLocalOpen(next)
    onOpenChange?.(next)
  }
  const panelId = useId()
  const localTrigger = useRef(null)
  const trigger = triggerRef ?? localTrigger
  const list = useRef(null)
  const dismiss = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  const focusOption = useCallback((button) => {
    if (!button) return
    button.focus({ preventScroll: true })
    revealChildInScrollContainer(list.current, button)
  }, [])
  const onPanelKey = (event) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Escape' || (singleChoice && !renderControls && event.key === 'Tab')) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
      }
      dismiss()
      return
    }
    if (!singleChoice) return
    const items = [...list.current.querySelectorAll('button:not(:disabled)')]
    if (renderControls && event.key === 'ArrowDown' && !list.current.contains(event.target)) {
      event.preventDefault()
      focusOption(items[0])
      return
    }
    const at = items.indexOf(event.target)
    if (at < 0) return
    const to = {
      ArrowDown: at + 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    focusOption(items[Math.max(0, Math.min(items.length - 1, to))])
  }
  const focusCurrent = useCallback(() => {
    const search = list.current?.parentElement.querySelector('[role="searchbox"]')
    if (search) {
      search.focus({ preventScroll: true })
      return
    }
    focusOption(list.current?.querySelector('input:checked:not(:disabled), [aria-pressed="true"]:not(:disabled)') || list.current?.querySelector('input:not(:disabled), button:not(:disabled)'))
  }, [focusOption])
  const panel = (
    <section
      id={panelId}
      role="dialog"
      aria-label={title}
      aria-describedby={modeLabel ? `${panelId}-mode` : undefined}
      className="erp-choice-popover__panel"
      data-picker={kind}
      onKeyDownCapture={onPanelKey}
      onBlur={(event) => {
        if ((!singleChoice || renderControls) && event.relatedTarget !== trigger.current && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <header>
        <div className="erp-choice-popover__heading">
          <strong>{title}</strong>
          {modeLabel && <small id={`${panelId}-mode`}>{modeLabel}</small>}
        </div>
        <Button type="text" size="small" icon={<CloseOutlined />} aria-label={closeLabel} onClick={dismiss} />
      </header>
      {renderControls?.(dismiss)}
      <div ref={list} className="erp-choice-popover__options">
        {children(dismiss)}
      </div>
    </section>
  )
  const buttonId = triggerId ?? `${panelId}-trigger`
  const control = (
    <Button
      ref={trigger}
      id={buttonId}
      className="erp-choice-popover__trigger erp-anchored-control-trigger"
      data-picker={kind}
      aria-label={`${label || title}：${current}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setOpen(true)
        } else if (event.key === 'Escape' && open) {
          event.preventDefault()
          event.stopPropagation()
          dismiss()
        }
      }}
    >
      <span>{current}</span><DownOutlined aria-hidden="true" />
    </Button>
  )
  return (
    <div className={['erp-choice-popover', className].filter(Boolean).join(' ')}>
      {label && <label htmlFor={buttonId}>{label}</label>}
      <AnchoredControlPopover
        trigger="click"
        open={open}
        onOpenChange={setOpen}
        placement="bottomLeft"
        getPopupContainer={(element) => element.closest('[data-choice-popup-container]') ?? getPopupContainer?.() ?? element.ownerDocument.body}
        afterOpenChange={(visible) => { if (visible && open) focusCurrent() }}
        content={panel}
      >
        {control}
      </AnchoredControlPopover>
    </div>
  )
}
