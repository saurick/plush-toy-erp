import React from 'react'
import { Modal } from 'antd'
import SurfacePanel from '@/common/components/layout/SurfacePanel'
import ScopedOverlayDialog, { useOverlayContainer } from '../overlay/ScopedOverlayDialog.jsx'
import { canRestoreOverlayFocus, OverlayDialogOpenContext, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import './app-modal.css'

function ScopedModal({ getContainer, rootClassName, modalRender, afterOpenChange, focusTriggerAfterClose = true, panelRef, ...props }) {
  const scoped = useOverlayContainer(props.open, getContainer, props.forceRender)
  const trigger = React.useRef(null)
  const previous = React.useRef(false)
  const [panelNode, setPanelNode] = React.useState(null)
  if (props.open && !previous.current && typeof document !== 'undefined') trigger.current = document.activeElement
  previous.current = props.open

  const handleScopedPanelRef = React.useCallback((node) => {
    setPanelNode(node || null)
    if (typeof panelRef === 'function') panelRef(node)
    else if (panelRef && typeof panelRef === 'object') panelRef.current = node
  }, [panelRef])

  // rc-dialog 仅在入场动效结束后聚焦内容；打开时尽早将焦点移入弹层，确保 Escape 在动效期间立即可用。
  React.useEffect(() => {
    if (!props.open || !panelNode || typeof document === 'undefined') return undefined
    let frame = 0
    let retried = false
    const ensureDialogFocus = () => {
      const wrap = panelNode.closest?.('.ant-modal-wrap')
      if (!wrap || wrap.contains(document.activeElement)) return
      if (wrap.style.display === 'none') {
        if (!retried) {
          retried = true
          frame = globalThis.requestAnimationFrame?.(ensureDialogFocus) || 0
        }
        return
      }
      const focusTarget = panelNode.querySelector?.('[tabindex="0"]') || wrap
      focusTarget.focus?.({ preventScroll: true })
    }
    ensureDialogFocus()
    return () => {
      if (frame) globalThis.cancelAnimationFrame?.(frame)
    }
  }, [props.open, panelNode])

  return (
    <OverlayDialogOpenContext.Provider value={props.open}>
      <Modal
        {...props}
        centered
        panelRef={handleScopedPanelRef}
        rootClassName={['app-modal-viewport', rootClassName].filter(Boolean).join(' ')}
        getContainer={scoped.getContainer}
        focusTriggerAfterClose={scoped.scope ? false : focusTriggerAfterClose}
        afterOpenChange={(open) => {
          if (!open && scoped.scope && focusTriggerAfterClose && canRestoreOverlayFocus(scoped.scope) && trigger.current?.isConnected) trigger.current.focus?.({ preventScroll: true })
          afterOpenChange?.(open)
        }}
        modalRender={(content) => {
          const body = scoped.scope ? <ScopedOverlayDialog open={props.open} mask={props.mask !== false}>{content}</ScopedOverlayDialog> : content
          return modalRender ? modalRender(body) : body
        }}
      />
    </OverlayDialogOpenContext.Provider>
  )
}

const backgroundIsolationStates = new WeakMap()

function setOptionalAttribute(element, name, value) {
  if (!element) return
  if (value) {
    element.setAttribute(name, value)
    return
  }
  element.removeAttribute(name)
}

function acquireBackgroundIsolation() {
  const appRoot = document.getElementById('root')
  if (!(appRoot instanceof HTMLElement)) return () => {}

  let state = backgroundIsolationStates.get(appRoot)
  if (state) {
    state.count += 1
  } else {
    state = {
      count: 1,
      hadInert: appRoot.hasAttribute('inert'),
      ariaHidden: appRoot.getAttribute('aria-hidden'),
    }
    backgroundIsolationStates.set(appRoot, state)
    appRoot.setAttribute('inert', '')
    appRoot.setAttribute('aria-hidden', 'true')
  }

  let released = false
  return () => {
    if (released) return
    released = true

    const activeState = backgroundIsolationStates.get(appRoot)
    if (!activeState) return
    activeState.count -= 1
    if (activeState.count > 0) return

    if (!activeState.hadInert) appRoot.removeAttribute('inert')
    if (activeState.ariaHidden === null) {
      appRoot.removeAttribute('aria-hidden')
    } else {
      appRoot.setAttribute('aria-hidden', activeState.ariaHidden)
    }
    backgroundIsolationStates.delete(appRoot)
  }
}

function PanelModal({
  open,
  onClose,
  children,
  className = '',
  role = 'dialog',
  ariaLabel = '',
  ariaLabelledBy = '',
  ariaDescribedBy = '',
  initialFocusSelector = '',
  busy = false,
}) {
  const scope = useOverlayScope()
  const dialogRef = React.useRef(null)
  const openRef = React.useRef(open)
  const releaseBackgroundIsolationRef = React.useRef(null)
  openRef.current = open

  const releaseBackgroundIsolation = React.useCallback(() => {
    releaseBackgroundIsolationRef.current?.()
    releaseBackgroundIsolationRef.current = null
  }, [])

  React.useLayoutEffect(() => {
    if (!open) releaseBackgroundIsolation()
  }, [open, releaseBackgroundIsolation])

  React.useEffect(
    () => () => releaseBackgroundIsolation(),
    [releaseBackgroundIsolation]
  )

  const handlePanelRef = React.useCallback(
    (element) => {
      const dialogElement = element?.closest?.('.ant-modal') || element
      dialogRef.current = dialogElement || null
      if (!dialogElement) return

      dialogElement.setAttribute('role', role)
      setOptionalAttribute(dialogElement, 'aria-label', ariaLabel)
      setOptionalAttribute(dialogElement, 'aria-labelledby', ariaLabelledBy)
      setOptionalAttribute(dialogElement, 'aria-describedby', ariaDescribedBy)
    },
    [ariaDescribedBy, ariaLabel, ariaLabelledBy, role]
  )

  const handleAfterOpenChange = React.useCallback(
    (isOpen) => {
      if (isOpen) {
        if (initialFocusSelector) {
          const initialFocusElement =
            dialogRef.current?.querySelector(initialFocusSelector)
          if (initialFocusElement instanceof HTMLElement) {
            initialFocusElement.focus({ preventScroll: true })
          }
        }
        if (!scope?.host.contains(dialogRef.current) && !releaseBackgroundIsolationRef.current) {
          releaseBackgroundIsolationRef.current = acquireBackgroundIsolation()
        }
        return
      }
      if (!openRef.current) releaseBackgroundIsolation()
    },
    [initialFocusSelector, releaseBackgroundIsolation, scope?.host]
  )

  return (
    <ScopedModal
      open={open}
      onCancel={busy ? undefined : onClose}
      afterOpenChange={handleAfterOpenChange}
      panelRef={handlePanelRef}
      className="app-modal"
      rootClassName="app-modal-root"
      width="min(640px, calc(100vw - 32px))"
      footer={null}
      closable={false}
      keyboard={!busy}
      maskClosable={!busy}
      focusTriggerAfterClose
      destroyOnHidden
      styles={{
        body: { padding: 0 },
        content: {
          padding: 0,
          overflow: 'visible',
          border: 0,
          background: 'transparent',
          boxShadow: 'none',
        },
        mask: {
          background: 'rgb(2 6 23 / 72%)',
          backdropFilter: 'blur(4px)',
        },
      }}
    >
      <SurfacePanel
        className={`relative z-10 w-full max-w-[640px] px-6 py-6 sm:px-8 sm:py-8 ${className}`}
      >
        {children}
      </SurfacePanel>
    </ScopedModal>
  )
}

export default function AppModal({ variant = 'standard', ...props }) {
  if (variant === 'panel') return <PanelModal {...props} />
  return <ScopedModal {...props} />
}
