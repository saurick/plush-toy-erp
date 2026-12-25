import React from 'react'
import { useModal } from '@/common/utils/antdApp'
import { canRestoreOverlayFocus, useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { ERP_MODAL_WIDTHS } from '../../utils/modalSizes.mjs'
import BusinessModal from './BusinessModal.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

function joinClassNames(...parts) {
  return parts.filter(Boolean).join(' ')
}

function findTopVisibleModal(scope) {
  if (typeof document === 'undefined') return null
  const visibleDialogs = Array.from(
    (scope?.enabled ? scope.host : document).querySelectorAll('.ant-modal')
  ).filter((dialog) => {
    const rect = dialog.getBoundingClientRect()
    const style = window.getComputedStyle(dialog)
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden'
    )
  })
  const layer = (dialog) => {
    const wrapper = dialog.closest('.ant-modal-wrap') || dialog
    return Number.parseFloat(window.getComputedStyle(wrapper).zIndex) || 0
  }
  visibleDialogs.sort((left, right) => layer(left) - layer(right))
  return visibleDialogs[visibleDialogs.length - 1] || null
}

function focusLatestVisibleBusinessFormModal(scope) {
  if (!canRestoreOverlayFocus(scope)) return true
  const dialog = findTopVisibleModal(scope)
  if (!dialog) return false
  // A delayed form callback must leave focus to a newer confirmation or dialog.
  if (!dialog.matches('.erp-business-action-modal--form')) return true
  if (
    document.activeElement instanceof Element &&
    dialog.contains(document.activeElement) &&
    document.activeElement !== document.body
  ) {
    return true
  }
  const firstControl = Array.from(
    dialog.querySelectorAll(
      [
        'input:not([type="hidden"]):not([disabled])',
        'textarea:not([disabled])',
        '.ant-select-selection-search-input:not([disabled])',
        '.ant-picker:not(.ant-picker-disabled)',
        '.ant-picker input:not([disabled])',
        '.ant-input-number-input:not([disabled])',
        'button:not([disabled])',
      ].join(', ')
    )
  ).find((control) => {
    const rect = control.getBoundingClientRect()
    const style = window.getComputedStyle(control)
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden'
    )
  })
  firstControl?.focus?.({ preventScroll: true })
  return (
    document.activeElement instanceof Element &&
    dialog.contains(document.activeElement) &&
    document.activeElement !== document.body
  )
}

export function scheduleBusinessFormModalFocus(delay = 0, scope = null) {
  let cancelled = false
  let timer = null
  let attempts = 0
  const run = () => {
    if (cancelled) return
    attempts += 1
    const focused = focusLatestVisibleBusinessFormModal(scope)
    if (!focused && attempts < 6) {
      timer = window.setTimeout(run, 80)
    }
  }
  timer = window.setTimeout(run, delay)
  return () => {
    cancelled = true
    if (timer) window.clearTimeout(timer)
  }
}

function focusBusinessFormModalAfterTransition(delay = 0, scope = null) {
  scheduleBusinessFormModalFocus(delay, scope)
}

export function scheduleBusinessFormModalTriggerFocus(triggerElementRef, openRef, scope) {
  // 弹窗已归还焦点时，延迟再聚焦会打断用户紧接着打开的下拉框。
  if (document.activeElement === triggerElementRef.current) return
  window.setTimeout(() => {
    // Closing can finish after this form reopened or another dialog took focus.
    if (openRef.current || !canRestoreOverlayFocus(scope)) return
    const trigger = triggerElementRef.current
    const topDialog = findTopVisibleModal(scope)
    if (topDialog && !topDialog.contains(trigger)) return
    if (trigger?.isConnected && typeof trigger.focus === 'function') {
      trigger.focus({ preventScroll: true })
    }
  }, 80)
}

export function BusinessFormModalTitle({ icon, title, description }) {
  return (
    <div className="erp-business-action-modal__title">
      {icon || null}
      <span>{title || '操作'}</span>
      {description ? <small>{description}</small> : null}
    </div>
  )
}

export default function BusinessFormModal({
  className,
  description,
  icon,
  title,
  size = 'localAction',
  width,
  maskClosable = true,
  children,
  open,
  dirty = false,
  taskInline = false,
  onCancel,
  okText = '保存',
  ...modalProps
}) {
  const modal = useModal()
  const overlayScope = useOverlayScope()
  const context = useBusinessPageContext()
  const inline = taskInline && Boolean(context?.taskBusiness)
  const discardRef = React.useRef(null)
  React.useEffect(() => () => discardRef.current?.destroy(), [])
  const close = (event) => {
    if (!dirty) return onCancel?.(event)
    if (discardRef.current) return undefined
    discardRef.current = modal.confirm({
      maskClosable: true,
      width: ERP_MODAL_WIDTHS.confirm,
      title: '放弃未保存的修改？',
      content: '当前填写的内容尚未保存，放弃后无法恢复。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      okButtonProps: { danger: true },
      autoFocusButton: 'cancel',
      onOk: () => onCancel?.(event),
      afterClose: () => { discardRef.current = null },
    })
    return undefined
  }
  const userAfterOpenChange = modalProps.afterOpenChange
  const triggerElementRef = React.useRef(null)
  const previousOpenRef = React.useRef(false)
  const modalTitle = React.isValidElement(title) ? (
    title
  ) : (
    <BusinessFormModalTitle
      icon={icon}
      title={title}
      description={description}
    />
  )
  const handleAfterOpenChange = React.useCallback(
    (open) => {
      userAfterOpenChange?.(open)
      if (inline || typeof document === 'undefined') return
      if (!open) {
        scheduleBusinessFormModalTriggerFocus(triggerElementRef, previousOpenRef, overlayScope)
        return
      }

      focusBusinessFormModalAfterTransition(160, overlayScope)
    },
    [userAfterOpenChange, inline, overlayScope]
  )
  React.useLayoutEffect(() => {
    if (
      open &&
      !previousOpenRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      triggerElementRef.current = document.activeElement
    }
    previousOpenRef.current = open
  }, [open])
  React.useEffect(() => {
    if (!open || inline || typeof window === 'undefined') return undefined
    return scheduleBusinessFormModalFocus(120, overlayScope)
  }, [open, inline, overlayScope])

  return (
    <BusinessModal
      {...modalProps}
      taskInline={taskInline}
      hasChanges={dirty}
      open={open}
      onCancel={inline ? onCancel : close}
      okText={okText}
      afterOpenChange={handleAfterOpenChange}
      className={joinClassNames(
        'erp-business-action-modal',
        'erp-business-action-modal--form',
        className
      )}
      size={size}
      width={width}
      title={modalTitle}
      maskClosable={maskClosable}
    >
      {children}
    </BusinessModal>
  )
}
