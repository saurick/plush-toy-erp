import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button, Checkbox, Popover, Typography } from 'antd'
import { WorkbenchToolbar } from './WorkbenchPattern.jsx'
import { Loading } from '@/common/components/loading'
import Select from '@/common/components/select/AppSelect'
import {
  ERP_DESIGN_PREVIEW_CHANNEL,
  ERP_DESIGN_PREVIEW_DOCUMENT,
  ERP_DESIGN_PREVIEW_ROLES,
  erpDesignModeForPath,
  erpDesignMobilePath,
  erpDesignMobileRole,
  normalizeERPDesignPath,
} from '../config/devERPDesignPreview.mjs'
import {
  previewAccounts,
  previewPassword,
  previewPhone,
} from '../erp-preview/previewAccounts.mjs'

const messageTimeoutMs = 15000

export default function DevERPDesignPreview({
  active,
  selection,
  navigation,
  label,
  onLocation,
  onRole,
}) {
  const { mode, path, from, legalFrom } = selection
  const frame = useRef(null)
  const mirroredRoute = useRef(null)
  const latest = useRef(null)
  const [revision, setRevision] = useState(0)
  const [handshake, setHandshake] = useState(0)
  const [status, setStatus] = useState('loading')
  const [smsEnabled, setSMSEnabled] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsId = useId()
  latest.current = { active, mode, onLocation }

  const send = useCallback((data) => {
    frame.current?.contentWindow?.postMessage(
      { channel: ERP_DESIGN_PREVIEW_CHANNEL, ...data },
      window.location.origin
    )
  }, [])

  const reset = useCallback(() => {
    mirroredRoute.current = null
    setHandshake(0)
    setStatus('loading')
    setSettingsOpen(false)
    setRevision((value) => value + 1)
  }, [])

  const changeSMS = useCallback((event) => {
    setSMSEnabled(event.target.checked)
  }, [])

  const simulateTaskReadFailure = useCallback(() => {
    send({ type: 'fail-task-read' })
    setSettingsOpen(false)
  }, [send])

  const simulateArrivalFailure = useCallback(() => {
    send({ type: 'fail-arrival-save' })
    setSettingsOpen(false)
  }, [send])

  const toggleSettings = useCallback(() => {
    setSettingsOpen((current) => !current)
  }, [])

  const keepPreviewFocus = useCallback((event) => {
    // A pointer focus transfer can scroll a narrow workbench before pointer-up.
    if (event.button === 0 && window.innerWidth <= 540) event.preventDefault()
  }, [])

  const changeRole = useCallback(
    (key) => {
      onRole(erpDesignMobilePath(key))
    },
    [onRole]
  )

  useEffect(() => {
    const receive = (event) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== window.location.origin ||
        event.data?.channel !== ERP_DESIGN_PREVIEW_CHANNEL
      ) {
        return
      }
      const { type } = event.data
      if (type === 'ready') {
        mirroredRoute.current = null
        setHandshake((current) => current + 1)
        setStatus('loading')
        return
      }
      if (type === 'opened' || type === 'failed') {
        setStatus(type === 'opened' ? 'ready' : 'failed')
        return
      }
      if (type !== 'location' || !latest.current.active) return
      const path = normalizeERPDesignPath(event.data.path)
      if (!path) return
      const from = normalizeERPDesignPath(event.data.from)
      const legalFrom = normalizeERPDesignPath(event.data.legalFrom)
      const mode = erpDesignModeForPath(path, latest.current.mode)
      mirroredRoute.current = {
        ...mirroredRoute.current,
        path,
        from,
        legalFrom,
      }
      latest.current.onLocation(mode, path, {
        from,
        legalFrom,
        replace: event.data.replace === true,
      })
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])

  useEffect(() => {
    if (!active || !handshake) return
    const mirrored = mirroredRoute.current
    if (
      mirrored?.path === path &&
      mirrored.from === from &&
      mirrored.legalFrom === legalFrom &&
      mirrored.smsEnabled === smsEnabled
    ) {
      return
    }
    const reset =
      path.startsWith('/admin-login') &&
      (mirrored?.path !== path || mirrored?.from !== from)
    mirroredRoute.current = { path, from, legalFrom, smsEnabled }
    send({ type: 'open', path, from, legalFrom, reset, smsEnabled })
  }, [active, handshake, path, from, legalFrom, send, smsEnabled])

  useEffect(() => {
    if (!active || status !== 'loading') return
    const timer = window.setTimeout(() => setStatus('failed'), messageTimeoutMs)
    return () => window.clearTimeout(timer)
  }, [active, revision, status])

  const role = erpDesignMobileRole(path)
  const loginSamples = (
    <div className="erp-dev-ui-design-settings">
      {Object.values(previewAccounts).map(({ name, username }) => (
        <div key={username}>
          {name} <code>{username}</code>
        </div>
      ))}
      <div>
        统一密码 <code>{previewPassword}</code>
      </div>
      <div>
        模拟手机号 <code>{previewPhone}</code>
      </div>
      <Checkbox checked={smsEnabled} onChange={changeSMS}>
        显示短信登录
      </Checkbox>
    </div>
  )
  return (
    <section
      className="erp-dev-ui-design-reader"
      aria-label={label}
      hidden={!active}
    >
      <WorkbenchToolbar surface className="erp-dev-ui-design-toolbar">
        {navigation}
        <div className="erp-dev-ui-design-scene">
          {mode === 'mobile-tasks' && (
            <Select
              label="预览岗位"
              className="erp-dev-ui-design-scope-select"
              value={role || erpDesignMobileRole(erpDesignMobilePath())}
              options={ERP_DESIGN_PREVIEW_ROLES}
              virtual={false}
              allowClear={
                false /* 不可清空：手机版预览必须选择一个岗位入口。 */
              }
              onChange={changeRole}
            />
          )}
          <Typography.Text type="secondary">仅演示数据</Typography.Text>
        </div>
        <div className="erp-dev-ui-design-scene">
          {mode === 'login' && (
            <Popover
              trigger="click"
              placement="bottomRight"
              content={loginSamples}
            >
              <Button onPointerDown={keepPreviewFocus}>演示账号</Button>
            </Popover>
          )}
          {mode === 'mobile-tasks' && (
            <Button
              disabled={status !== 'ready'}
              aria-expanded={settingsOpen}
              aria-controls={settingsId}
              onPointerDown={keepPreviewFocus}
              onClick={toggleSettings}
            >
              演示设置
            </Button>
          )}
          <Button onPointerDown={keepPreviewFocus} onClick={reset}>重置演示</Button>
        </div>
      </WorkbenchToolbar>
      {mode === 'mobile-tasks' && settingsOpen && (
        <WorkbenchToolbar
          id={settingsId}
          className="erp-dev-ui-design-toolbar"
          role="group"
          aria-label="故障模拟"
        >
          <Button onPointerDown={keepPreviewFocus} onClick={simulateTaskReadFailure}>
            模拟下次任务读取失败
          </Button>
          <Button onPointerDown={keepPreviewFocus} onClick={simulateArrivalFailure}>模拟下次到货提交失败</Button>
        </WorkbenchToolbar>
      )}
      <div
        data-workbench-area="content"
        className={`erp-dev-ui-design-stage erp-workbench-surface erp-workbench-surface--flush erp-dev-erp-design-stage${mode === 'mobile-tasks' ? ' is-mobile-preview' : ''}`}
        aria-busy={status === 'loading'}
      >
        <iframe
          key={revision}
          ref={frame}
          title={label}
          className="erp-dev-ui-design-frame erp-dev-erp-design-frame"
          sandbox="allow-scripts allow-same-origin allow-forms"
          referrerPolicy="same-origin"
          src={ERP_DESIGN_PREVIEW_DOCUMENT}
          tabIndex={status === 'ready' && active ? 0 : -1}
        />
        {status !== 'ready' && (
          <div
            className="erp-dev-ui-design-feedback"
            role={status === 'failed' ? 'alert' : undefined}
          >
            {status === 'loading' ? (
              <Loading title="正在打开 ERP 演示" />
            ) : (
              <Loading
                title="ERP 演示加载失败"
                actions={<Button onClick={reset}>重新加载</Button>}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
