import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Button, Result } from 'antd'
import { Loading } from '@/common/components/loading'
import Select from '@/common/components/select/AppSelect'
import DevUIDesignPreviewToolbar from '../components/DevUIDesignPreviewToolbar'
import { getUIDesignStateOptions, prepareUIDesignSandboxSource, UI_DESIGN_DESKTOP_SCENES, UI_DESIGN_PREVIEW_MODES, UI_DESIGN_PREVIEW_TIMEOUT_MS } from '../config/devUIDesign.mjs'
import designHTML from '../../../../docs/product/ui-design/index.html?raw'

export default function DevUIDesignPreview({ active, page, onModeChange, onPageChange, headerTools, fullscreen, setFullscreen }) {
  const [frameSeed, setFrameSeed] = useState({ page, revision: 0 })
  const previewId = `${frameSeed.page}-${frameSeed.revision}`
  const [previewState, setPreviewState] = useState(null)
  const [simulationState, setSimulationState] = useState(null)
  const [mobileScene, setMobileScene] = useState(null)
  const previewStatus = previewState?.id === previewId ? previewState.status : 'loading'
  const simulationValue = simulationState?.id === previewId ? simulationState.value : undefined
  const stateOptions = getUIDesignStateOptions(page)
  const frameRef = useRef(null)
  const readerRef = useRef(null)
  const fullscreenButtonRef = useRef(null)
  const fullscreenExitButtonRef = useRef(null)
  const modeChangeRef = useRef(onModeChange)
  const pageInfo = useRef(null)
  const reportedPage = useRef(null)
  pageInfo.current = { active, page, onPageChange }
  useEffect(() => { modeChangeRef.current = onModeChange }, [onModeChange])
  const source = useMemo(
    () => prepareUIDesignSandboxSource(designHTML, frameSeed),
    [frameSeed]
  )

  useEffect(() => {
    setSimulationState((current) => current?.id === previewId ? current : { id: previewId, value: undefined })
    const frame = frameRef.current
    let timeout
    const finish = (status, reason) => {
      window.clearTimeout(timeout)
      setPreviewState({
        id: previewId,
        status,
        reason: ['script', 'empty', 'layout', 'timeout'].includes(reason) ? reason : undefined,
      })
    }
    const check = () => {
      window.clearTimeout(timeout)
      if (document.hidden) return
      setPreviewState({ id: previewId, status: 'loading' })
      timeout = window.setTimeout(() => finish('failed', 'timeout'), UI_DESIGN_PREVIEW_TIMEOUT_MS)
      frame?.contentWindow?.postMessage({ type: 'ui-design-preview-check', previewId }, '*')
    }
    const onMessage = (event) => {
      if (event.source !== frame?.contentWindow || event.data?.previewId !== previewId) return
      const { current } = pageInfo
      if (event.data.type === 'ui-design-desktop-scene') {
        const { scene } = event.data
        if (!UI_DESIGN_DESKTOP_SCENES.some(({ value }) => value === scene)) return
        const firstReport = reportedPage.current?.id !== previewId
        reportedPage.current = { id: previewId, scene }
        if (current.active && current.page !== scene && !firstReport) current.onPageChange(scene, { replace: event.data.replace === true })
        return
      }
      if (event.data.type === 'ui-design-mobile-scene' && current.page === 'mobile-tasks') {
        setMobileScene({ id: previewId, scene: event.data.scene })
        return
      }
      if (event.data.type === 'ui-design-switch-entry') {
        const { mode } = event.data
        if (!UI_DESIGN_PREVIEW_MODES.some(({ value }) => value === mode)) return
        modeChangeRef.current(mode)
        return
      }
      if (event.data.type === 'ui-design-data-state-change') {
        if (!getUIDesignStateOptions(reportedPage.current?.scene ?? current.page).some(({ key }) => key === event.data.value)) return
        setSimulationState((current) => current?.id === previewId && current.value !== undefined && current.value !== event.data.value
          ? { id: previewId, value: event.data.value }
          : current)
        return
      }
      if (
        !active || document.hidden ||
        event.data.type !== 'ui-design-preview-status' ||
        !['ready', 'failed'].includes(event.data.status)
      ) return
      finish(event.data.status, event.data.reason)
    }
    window.addEventListener('message', onMessage)
    if (active) {
      document.addEventListener('visibilitychange', check)
      frame?.addEventListener('load', check)
      check()
    }
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('message', onMessage)
      document.removeEventListener('visibilitychange', check)
      frame?.removeEventListener('load', check)
    }
  }, [active, previewId])

  useEffect(() => {
    if (!active || previewStatus !== 'ready' || !UI_DESIGN_DESKTOP_SCENES.some(({ value }) => value === page)) return
    if (reportedPage.current?.scene === page) return
    frameRef.current?.contentWindow?.postMessage({ type: 'ui-design-change-desktop-scene', value: page, previewId }, '*')
  }, [active, page, previewId, previewStatus])

  useEffect(() => {
    if (!fullscreen) return undefined
    const reader = readerRef.current
    const trigger = fullscreenButtonRef.current
    const hidden = []
    for (
      let element = reader;
      element?.parentElement;
      element = element.parentElement
    ) {
      hidden.push(
        ...[...element.parentElement.children].filter(
          (sibling) => sibling !== element
        )
      )
      if (element.parentElement === document.body) break
    }
    const previous = hidden.map((element) => [element, element.inert])
    hidden.forEach((element) => {
      element.inert = true
    })
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    fullscreenExitButtonRef.current?.focus()
    const onKey = (event) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setFullscreen(false)
      }
      if (event.key !== 'Tab') return
      const controls = [
        ...reader.querySelectorAll(
          'button:not([disabled]),[role="combobox"]:not(:disabled),iframe,[data-design-focus-guard]'
        ),
      ]
      const first = controls[0]
      const last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    const onMessage = (event) => {
      if (
        event.source === frameRef.current?.contentWindow &&
        event.data?.type === 'ui-design-escape'
      ) {
        setFullscreen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('message', onMessage)
    return () => {
      document.body.style.overflow = overflow
      previous.forEach(([element, inert]) => {
        element.inert = inert
      })
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('message', onMessage)
      trigger?.focus({ preventScroll: true })
    }
  }, [fullscreen, setFullscreen])

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([designHTML], { type: 'text/html;charset=utf-8' })
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'erp-ui-interaction-design.html'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const send = (message) => frameRef.current?.contentWindow?.postMessage({ ...message, previewId }, '*')
  const reset = () => setFrameSeed((current) => ({ page, revision: current.revision + 1 }))
  const desktop = UI_DESIGN_DESKTOP_SCENES.some(({ value }) => value === page)

  return (
    <section
      ref={readerRef}
      className={`erp-dev-ui-design-reader${fullscreen ? ' is-fullscreen' : ''}`}
      hidden={!active}
      role={fullscreen ? 'dialog' : 'region'}
      aria-modal={fullscreen ? 'true' : undefined}
      aria-label={fullscreen ? '交互设计全屏预览' : '最新可交互设计'}
    >
      {active && (
        <DevUIDesignPreviewToolbar
          mobile={page === 'mobile-tasks'}
          scene={mobileScene?.id === previewId ? mobileScene.scene : null}
          ready={previewStatus === 'ready'}
          onSceneChange={(field, value) => send({ type: 'ui-design-change-mobile-scene', field, value })}
          headerTools={headerTools}
          fullscreen={fullscreen}
          fullscreenButtonRef={fullscreenButtonRef}
          fullscreenExitButtonRef={fullscreenExitButtonRef}
          onFullscreen={() => setFullscreen((value) => !value)}
          onReset={reset}
          onDownload={download}
        >
          {desktop ? (
            <Select
              label="桌面场景"
              className="erp-dev-ui-design-scope-select"
              value={page}
              allowClear={false /* 不可清空：桌面场景必须对应一个预览页面。 */}
              disabled={previewStatus !== 'ready'}
              virtual={false}
              options={UI_DESIGN_DESKTOP_SCENES}
              getPopupContainer={(trigger) => trigger.parentElement}
              onChange={(value) => send({ type: 'ui-design-change-desktop-scene', value })}
            />
          ) : null}
          {stateOptions.length ? (
            <Select
              label="状态模拟"
              placeholder="状态模拟"
              className="erp-dev-ui-design-state-select"
              disabled={previewStatus !== 'ready'}
              value={simulationValue}
              virtual={false}
              options={stateOptions.map(({ key, label }) => ({ value: key, label }))}
              getPopupContainer={(trigger) => trigger.parentElement}
              onChange={(value) => {
                setSimulationState({ id: previewId, value })
                send({ type: 'ui-design-data-state', value: value ?? 'data' })
              }}
            />
          ) : null}
        </DevUIDesignPreviewToolbar>
      )}
      <div
        className="erp-dev-ui-design-stage"
        aria-busy={previewStatus === 'loading'}
        data-preview-failure={previewStatus === 'failed' ? previewState?.reason : undefined}
      >
        <iframe
          ref={frameRef}
          key={previewId}
          title="ERP 最新可交互设计"
          tabIndex={active && previewStatus === 'ready' ? 0 : -1}
          aria-hidden={!active || previewStatus !== 'ready' || undefined}
          sandbox="allow-scripts allow-downloads"
          srcDoc={source}
          className="erp-dev-ui-design-frame"
        />
        {previewStatus !== 'ready' ? (
          <div className="erp-dev-ui-design-feedback">
            {previewStatus === 'loading' ? (
              <Loading title="正在加载交互预览" description="正在准备设计内容，请稍候…" />
            ) : (
              <Result
                status="warning"
                title="交互预览未能显示"
                subTitle="请重新加载预览后继续查看。"
                extra={(
                  <Button icon={<ReloadOutlined />} onClick={reset}>
                    重新加载预览
                  </Button>
                )}
              />
            )}
          </div>
        ) : null}
      </div>
      {fullscreen ? (
        <button
          type="button"
          className="erp-dev-ui-design-focus-guard"
          data-design-focus-guard
          aria-label="返回全屏操作区"
          onFocus={() => fullscreenExitButtonRef.current?.focus()}
        />
      ) : null}
    </section>
  )
}
