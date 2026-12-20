import React, { useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Drawer } from 'antd'
import { SidePanelContext } from '../layout/SidePanelLayout.jsx'
import { useOverlayContainer, useOverlayDialog } from '../overlay/ScopedOverlayDialog.jsx'
import { canRestoreOverlayFocus, OverlayDialogOpenContext, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'

// 旧入口用数字或 min(宽度, 视口) 表达内容所需宽度。实际上下限由分栏的内容盒计算。
function preferredWidth(width) {
  if (width === 'calc(100vw - 24px)') return Infinity
  if (typeof width === 'number') return width
  return Number(width?.match(/^(?:min\(\s*)?(\d+)px/u)?.[1]) || undefined
}

function DockedPanel({ host, lockSource, sidePanel, ...props }) {
  const key = useId()
  const layer = useRef(null)
  const { register, update, target, selected } = host
  const { width, styles, keyboard } = props
  const { purpose, initialRatio, min, max, minOther } = sidePanel ?? {}
  const scope = useOverlayScope()
  const open = props.open && scope?.visible !== false
  const locked = lockSource || keyboard === false
  useLayoutEffect(() => {
    if (open) return register(key)
    return undefined
  }, [key, open, register])
  useLayoutEffect(() => {
    if (open) update(key, { purpose, initialRatio, min, max, minOther, width: preferredWidth(width), locked })
  }, [key, open, purpose, initialRatio, min, max, minOther, width, locked, update])

  // 预挂载内容在宿主选中之前不可聚焦。显露后补齐键盘入口，保留搜索框等业务焦点。
  useLayoutEffect(() => {
    if (!open || selected !== key || props.autoFocus === false) return undefined
    const frame = requestAnimationFrame(() => {
      const node = layer.current
      if (node && !node.contains(document.activeElement)) {
        node.querySelector('.ant-drawer-open')?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [key, open, props.autoFocus, selected])

  // 保持表单、页脚和焦点回调的实例。面板只负责内容，布局、尺寸和层次由工作区负责。
  if (!target) return null
  return createPortal(
    <div ref={layer} hidden={selected !== key}>
      <PanelContent
        {...props}
        panelScope={scope}
        getContainer={false}
        mask={false}
        push={false}
        motion={{ motionAppear: false, motionEnter: false, motionLeave: false }}
        aria-modal="false"
        width="100%"
        styles={{ ...styles, wrapper: { ...styles?.wrapper, boxShadow: 'none', maxWidth: '100%' } }}
      />
    </div>,
    target
  )
}

export default function AppDrawer({ lockSource = false, sidePanel, ...props }) {
  const host = useContext(SidePanelContext)
  const dialog = useContext(OverlayDialogOpenContext)
  // 手机导航、底部选择器、独立全屏容器及弹窗内的二级内容由各自的焦点范围承载。
  if (host && (props.placement ?? 'right') === 'right' && props.getContainer === undefined &&
      dialog === undefined) {
    return <DockedPanel host={host} lockSource={lockSource} sidePanel={sidePanel} {...props} />
  }
  return <PanelContent {...props} />
}

function PanelContent({ panelScope, panelRef, getContainer, ...props }) {
  const [panel, setPanel] = useState(null)
  const trigger = useRef(null)
  useLayoutEffect(() => {
    if (props.open) trigger.current = document.activeElement
  }, [props.open])
  const scoped = useOverlayContainer(props.open, getContainer, props.forceRender)
  const attach = useCallback((node) => {
    setPanel(node)
    if (typeof panelRef === 'function') panelRef(node)
    else if (panelRef) panelRef.current = node
  }, [panelRef])
  useOverlayDialog(panel, props.open, panelScope ?? scoped.scope, props.mask !== false)
  return <Drawer
    {...props}
    panelRef={attach}
    getContainer={scoped.getContainer}
    afterOpenChange={(open) => {
      const active = document.activeElement
      const keepFocus = !open && (getContainer === false
        ? active !== document.body && !panel?.closest('.ant-drawer')?.contains(active)
        : scoped.scope && !canRestoreOverlayFocus(scoped.scope))
      props.afterOpenChange?.(open)
      // 仅纠正组件自动回焦，后续由用户或业务主动取得的焦点优先。
      if (!keepFocus) return
      queueMicrotask(() => {
        if (active?.isConnected && (document.activeElement === trigger.current || document.activeElement === document.body)) {
          active.focus?.({ preventScroll: true })
        }
      })
    }}
  />
}
