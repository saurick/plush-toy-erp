import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Dropdown, Space } from 'antd'
import { CloseOutlined, DownloadOutlined, FullscreenExitOutlined, FullscreenOutlined, ReloadOutlined } from '@ant-design/icons'
import { Link, useNavigate } from 'react-router-dom'
import Select from '@/common/components/select/AppSelect'
import AnchoredControlPopover from '@/common/components/overlay/AnchoredControlPopover'
import { DEV_TASK_HANDLING_ROUTE } from '../config/devRoutes.mjs'

const MIN_INLINE_HEADER_WIDTH = 816
const MIN_INLINE_MOBILE_TOOLBAR_WIDTH = 1040
const selectContainer = (trigger) => trigger.parentElement
const toolbarPopupContainer = (trigger) => trigger.closest('.erp-dev-ui-design-reader.is-fullscreen, .erp-dev-ui-design-page')

export default function DevUIDesignPreviewToolbar({
  mobile, scene, ready, onSceneChange, children, headerTools, fullscreen, fullscreenButtonRef, fullscreenExitButtonRef,
  onFullscreen, onReset, onDownload,
}) {
  const toolbar = useRef(null)
  const settingsButton = useRef(null)
  const headerMoreButton = useRef(null)
  const fullscreenMoreButton = useRef(null)
  const moreFocusFrame = useRef(null)
  const settings = useRef(null)
  const [compactHeader, setCompactHeader] = useState(false)
  const [compactToolbar, setCompactToolbar] = useState(false)
  const [popup, setPopup] = useState(null)
  const navigate = useNavigate()

  useLayoutEffect(() => () => window.cancelAnimationFrame(moreFocusFrame.current), [popup])

  useLayoutEffect(() => {
    if (!headerTools) return undefined
    const header = headerTools.closest('.erp-dev-ui-design-header')
    const measure = () => {
      const narrow = header.clientWidth < MIN_INLINE_HEADER_WIDTH
      setCompactHeader(narrow)
      if (!narrow) setPopup((current) => current === 'header-more' ? null : current)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    return () => observer.disconnect()
  }, [headerTools])

  useLayoutEffect(() => {
    if (!mobile) return undefined
    const element = toolbar.current
    const measure = () => {
      const narrow = element.clientWidth < MIN_INLINE_MOBILE_TOOLBAR_WIDTH
      setCompactToolbar(narrow)
      if (!narrow) setPopup((current) => current === 'header-more' ? current : null)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [mobile])

  const dismissPopup = useCallback(() => {
    const trigger = {
      settings: settingsButton,
      'header-more': headerMoreButton,
      'fullscreen-more': fullscreenMoreButton,
    }[popup]
    setPopup(null)
    trigger?.current?.focus({ preventScroll: true })
  }, [popup])

  useEffect(() => {
    if (!popup) return undefined
    // 点进独立的手机文档时，宿主收不到该次 pointerdown。
    const dismiss = () => setPopup(null)
    const onKey = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      dismissPopup()
    }
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', dismiss)
    }
  }, [popup, dismissPopup])

  const changePopup = (name, open) => {
    setPopup((current) => {
      if (open) return name
      return current === name ? null : current
    })
  }
  const focusMoreMenu = useCallback((menu) => {
    window.cancelAnimationFrame(moreFocusFrame.current)
    if (menu) {
      moreFocusFrame.current = window.requestAnimationFrame(() => {
        menu.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true })
      })
    }
  }, [])
  const renderMoreMenu = useCallback((menu) => (
    <div ref={focusMoreMenu}>{menu}</div>
  ), [focusMoreMenu])
  const actions = [
    { key: 'reset', label: '重置演示', icon: <ReloadOutlined aria-hidden="true" />, onClick: onReset },
    { key: 'download', label: '下载 HTML', icon: <DownloadOutlined aria-hidden="true" />, onClick: onDownload },
  ]
  const actionButtons = actions.map(({ key, ...action }) => (
    <Button key={key} icon={action.icon} onClick={action.onClick}>{action.label}</Button>
  ))
  const supportLabel = '设备支持范围'
  const supportLink = mobile ? <Link to={DEV_TASK_HANDLING_ROUTE}>{supportLabel}</Link> : null
  const renderActions = (compact, inFullscreen) => {
    const fullscreenLabel = inFullscreen ? '退出全屏' : compact ? '全屏' : '全屏预览'
    const morePopup = inFullscreen ? 'fullscreen-more' : 'header-more'
    const moreOpen = popup === morePopup
    return (
      <div className="erp-dev-ui-design-preview-actions" role="group" aria-label="预览操作">
        {inFullscreen && !compact ? supportLink : null}
        {!compact && actionButtons}
        <Button
          ref={inFullscreen ? fullscreenExitButtonRef : fullscreenButtonRef}
          aria-label={fullscreenLabel}
          icon={inFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          onClick={() => {
            setPopup(null)
            onFullscreen()
          }}
        >
          {fullscreenLabel}
        </Button>
        {compact && (
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            open={moreOpen}
            destroyOnHidden
            getPopupContainer={toolbarPopupContainer}
            onOpenChange={(open) => changePopup(morePopup, open)}
            popupRender={moreOpen ? renderMoreMenu : undefined}
            menu={{
              items: mobile
                ? [{ key: 'devices', label: supportLabel, onClick: () => navigate(DEV_TASK_HANDLING_ROUTE) }, ...actions]
                : actions,
            }}
          >
            <Button
              ref={inFullscreen ? fullscreenMoreButton : headerMoreButton}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
            >
              更多
            </Button>
          </Dropdown>
        )}
      </div>
    )
  }
  const headerActions = headerTools && createPortal(renderActions(compactHeader, false), headerTools)
  const fullscreenActions = fullscreen && renderActions(mobile ? compactToolbar : compactHeader, true)
  if (!mobile) {
    return (
      <>
        {headerActions}
        {fullscreen || React.Children.toArray(children).length > 0 ? (
          <div className="erp-dev-ui-design-toolbar">
            <Space wrap>{children}</Space>
            {fullscreenActions}
          </div>
        ) : null}
      </>
    )
  }

  const fields = (
    <div className="erp-dev-ui-design-scene" role="group" aria-label="手机预览场景">
      <Select
        label="预览身份"
        className="erp-dev-ui-design-scope-select"
        allowClear={false /* 不可清空：手机演示必须绑定一个预览身份。 */}
        virtual={false}
        popupMatchSelectWidth
        disabled={!ready || !scene}
        value={scene?.identity}
        options={scene?.identities}
        getPopupContainer={selectContainer}
        onChange={(value) => onSceneChange('identity', value)}
      />
      {scene?.role !== null && (
        <Select
          label="预览岗位"
          className="erp-dev-ui-design-scope-select"
          allowClear={false /* 不可清空：普通岗位场景必须指定办理岗位。 */}
          virtual={false}
          popupMatchSelectWidth
          disabled={!ready || !scene}
          value={scene?.role}
          options={scene?.roles.map((role) => ({ label: role, value: role }))}
          getPopupContainer={selectContainer}
          onChange={(value) => onSceneChange('role', value)}
        />
      )}
      {children}
    </div>
  )
  const current = scene?.role ?? scene?.identities.find(({ value }) => value === scene.identity)?.label
  return (
    <>
      {headerActions}
      <div
        ref={toolbar}
        className="erp-dev-ui-design-toolbar erp-dev-ui-design-mobile-toolbar"
        role="group"
        aria-label="手机版预览工具栏"
      >
        {compactToolbar ? (
          <AnchoredControlPopover
            trigger="click"
            placement="bottomLeft"
            open={popup === 'settings'}
            destroyOnHidden
            getPopupContainer={toolbarPopupContainer}
            onOpenChange={(open) => changePopup('settings', open)}
            afterOpenChange={(open) => { if (open) settings.current?.querySelector('[role="combobox"]')?.focus({ preventScroll: true }) }}
            content={(
              <section ref={settings} role="dialog" aria-label="预览设置" className="erp-dev-ui-design-settings">
                <header>
                  <strong>预览设置</strong>
                  <Button type="text" size="small" icon={<CloseOutlined />} aria-label="收起预览设置" onClick={dismissPopup} />
                </header>
                {fields}
              </section>
            )}
          >
            <Button ref={settingsButton} aria-haspopup="dialog" aria-expanded={popup === 'settings'} className="erp-dev-ui-design-settings-trigger">
              预览设置{current && <span className="erp-dev-ui-design-scene-label"> · {current}</span>}
            </Button>
          </AnchoredControlPopover>
        ) : fields}
        {fullscreen ? fullscreenActions : !compactHeader && supportLink}
      </div>
    </>
  )
}
