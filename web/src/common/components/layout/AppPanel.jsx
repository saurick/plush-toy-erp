import React, { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloseOutlined } from '@ant-design/icons'
import { PageTabHierarchyContext } from '../navigation/PageTabHierarchyContext.mjs'
import AppModal from '../modal/AppModal.jsx'
import { useOverlayDialog } from '../overlay/ScopedOverlayDialog.jsx'
import { hasVisibleOverlayPopup, OverlayDialogOpenContext, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import { SidePanelContext } from './SidePanelLayout.jsx'
import './appPanel.css'

function PanelContent({
  title, titleId, children, extra, footer, closeIcon, closable = true, onClose, panelRef,
  className, classNames = {}, styles = {}, docked, onKeyDown,
}) {
  const end = closable?.placement === 'end'
  const close = closable && closeIcon !== false && (
    <button type="button" className="app-panel-close" aria-label={closable['aria-label'] || '关闭'} onClick={onClose}>
      {closeIcon ?? <CloseOutlined aria-hidden />}
    </button>
  )
  // Portal 继承来源页的上下文，详情的首排导航从本面板开始计算。
  const frame = (
    <div className="app-panel-frame">
      <div
        ref={panelRef}
        className={['app-panel-content', className, classNames.content].filter(Boolean).join(' ')}
        role={docked ? 'dialog' : undefined}
        aria-modal={docked ? false : undefined}
        aria-labelledby={docked && title ? titleId : undefined}
        tabIndex={docked ? -1 : undefined}
        onKeyDown={onKeyDown}
      >
        {(title || extra || close) && (
          <div className={['app-panel-header', classNames.header].filter(Boolean).join(' ')} style={styles.header}>
            <div className="app-panel-header-title">
              {!end && close}
              <div id={titleId} className="app-panel-title">{title}</div>
            </div>
            {extra && <div className="app-panel-extra">{extra}</div>}
            {end && close}
          </div>
        )}
        <div className={['app-panel-body', classNames.body].filter(Boolean).join(' ')} style={styles.body}>{children}</div>
        {footer && <div className="app-panel-footer" style={styles.footer}>{footer}</div>}
      </div>
    </div>
  )
  return <PageTabHierarchyContext.Provider value={0}>{frame}</PageTabHierarchyContext.Provider>
}

function DockedPanel({ host, lockSource, sidePanel, ...props }) {
  const key = useId()
  const [layer, setLayer] = useState(null)
  const [retained, setRetained] = useState(false)
  const entered = useRef(false)
  const { register, update, target, selected } = host
  const { width, keyboard, open, afterOpenChange, destroyOnHidden, forceRender, onClose } = props
  const { purpose, initialRatio, maxRatio, min, max, minOther } = sidePanel ?? {}
  const scope = useOverlayScope()
  const active = open && scope?.visible !== false
  const visible = active && selected === key
  const locked = lockSource || keyboard === false
  useOverlayDialog(layer, visible, scope, false)

  useLayoutEffect(() => {
    if (active) return register(key)
    return undefined
  }, [key, active, register])
  useLayoutEffect(() => {
    if (!active) return
    // 记录类按用途分配比例，指定内容宽度的阅读器也受两栏最小宽度约束。
    const preferred = typeof width === 'number' ? width : Number(width?.match(/^(?:min\(\s*)?(\d+)px/u)?.[1]) || undefined
    update(key, { purpose, initialRatio, maxRatio, min, max, minOther, width: preferred, locked })
  }, [key, active, purpose, initialRatio, maxRatio, min, max, minOther, width, locked, update])
  useLayoutEffect(() => {
    if (open) setRetained(true)
    else if (destroyOnHidden) setRetained(false)
  }, [open, destroyOnHidden])

  // 被下一层暂时遮住或工作区切换不代表关闭，保留输入和查阅位置。
  useLayoutEffect(() => {
    if (!visible || !layer) return
    if (!layer.contains(document.activeElement)) layer.querySelector('.app-panel-content')?.focus({ preventScroll: true })
  }, [visible, layer])
  useLayoutEffect(() => {
    if (visible && layer && !entered.current) {
      entered.current = true
      afterOpenChange?.(true)
    } else if (!open && entered.current) {
      entered.current = false
      afterOpenChange?.(false)
    }
  }, [visible, layer, open, afterOpenChange])

  if (!target || !(open || forceRender || (retained && !destroyOnHidden))) return null
  const keyDown = (event) => {
    // 输入框可阻止浏览器默认行为，只有消耗 Escape 的控件才停止冒泡。
    if (event.key !== 'Escape' || event.nativeEvent.isComposing ||
        !event.currentTarget.contains(event.target) || hasVisibleOverlayPopup(scope)) return
    event.stopPropagation()
    if (keyboard !== false) onClose?.(event)
  }
  return createPortal(
    <div ref={setLayer} hidden={!visible} className={['app-panel', visible && 'app-panel-open', props.rootClassName].filter(Boolean).join(' ')}>
      <PanelContent {...props} docked titleId={key} onKeyDown={keyDown} />
    </div>,
    target
  )
}

export function appPanelMotion({ full, bottom, suppressOpenMotion }) {
  if (suppressOpenMotion || (full && !bottom)) {
    return { transitionName: '', maskTransitionName: '' }
  }
  if (bottom) return { transitionName: 'app-panel-slide', maskTransitionName: 'app-panel-dim' }
  return {}
}

export default function AppPanel({ lockSource = false, sidePanel, standalone, ...props }) {
  const host = useContext(SidePanelContext)
  const dialog = useContext(OverlayDialogOpenContext)
  const titleId = useId()
  if (host && !standalone && props.getContainer === undefined && dialog === undefined) {
    return <DockedPanel host={host} lockSource={lockSource} sidePanel={sidePanel} {...props} />
  }
  // 底部弹层与居中面板共用弹窗的隔离、焦点和返回机制。
  const { open, width, onClose, keyboard, maskClosable, getContainer, afterOpenChange, forceRender, destroyOnHidden, suppressOpenMotion } = props
  const full = width === '100%'
  const bottom = props.placement === 'bottom'
  return (
    <AppModal
      open={open}
      width={width}
      onCancel={onClose}
      getContainer={getContainer}
      focusTriggerAfterClose={props.focusTriggerAfterClose}
      keyboard={keyboard}
      maskClosable={maskClosable}
      afterOpenChange={afterOpenChange}
      forceRender={forceRender}
      destroyOnHidden={destroyOnHidden}
      closable={false}
      footer={null}
      panelRef={(node) => node?.setAttribute('aria-labelledby', titleId)}
      rootClassName={['app-panel', open && 'app-panel-open', 'app-panel-dialog', full && 'app-panel-dialog--full', props.rootClassName].filter(Boolean).join(' ')}
      className={bottom ? 'app-panel-bottom' : undefined}
      {...appPanelMotion({ full, bottom, suppressOpenMotion })}
      style={full || bottom ? {
        maxWidth: '100%',
        margin: 0,
        paddingBottom: 0,
        ...(bottom ? { verticalAlign: 'bottom' } : {}),
      } : undefined}
      styles={{
        content: {
          padding: 0,
          overflow: 'hidden',
          ...(full ? { borderRadius: 0 } : {}),
          ...(bottom ? { borderRadius: '18px 18px 0 0' } : {}),
        },
        body: { overflow: 'hidden' },
        ...(bottom ? {
          wrapper: { overflow: 'hidden' },
          mask: { opacity: 'var(--app-panel-dim, 1)' },
        } : {}),
      }}
    >
      <PanelContent {...props} titleId={titleId} />
    </AppModal>
  )
}
