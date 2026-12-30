import React, { useState } from 'react'
import { Button } from 'antd'
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons'
import { copyWithFeedback } from '@/common/components/feedback/ClipboardCopyButton.jsx'
import { formatBuildCode } from '@/common/runtime/buildIdentity.mjs'
import BusinessTextArea from '../../components/business-list/BusinessTextArea.jsx'

function CopyVersionInfo({ text }) {
  const label = '版本信息'
  const [manualText, setManualText] = useState('')
  const copy = async (event) => {
    const copied = await copyWithFeedback(text, label, event.currentTarget)
    setManualText(copied ? '' : text)
  }
  return (
    <>
      <Button block icon={<CopyOutlined aria-hidden="true" />} onClick={copy}>复制{label}</Button>
      {manualText === text && text && (
        <label className="mobile-account-copy">
          请长按选择并复制以下内容
          <BusinessTextArea readOnly value={text} minRows={6} />
        </label>
      )}
    </>
  )
}

export default function MobileSystemInfo({ identity: { status, web, server, retry, loading, supportText } }) {
  return (
    <>
      <section className="mobile-mine-card mobile-account-details" data-testid="mobile-system-version-card">
        <div className="mobile-account-status" role="status" data-tone={status.tone}>
          <strong data-testid="mobile-system-version-status">{status.label}</strong>
          {['warning', 'error'].includes(status.tone) && <p>{status.description}</p>}
        </div>
        <dl className="mobile-account-facts">
          <div className="mobile-account-fact"><dt>系统版本</dt><dd data-testid="mobile-system-version-value">{status.systemVersion}</dd></div>
          <div className="mobile-account-fact"><dt>网页构建号</dt><dd data-testid="mobile-web-build">{formatBuildCode(web)}</dd></div>
          <div className="mobile-account-fact"><dt>服务构建号</dt><dd>{server ? formatBuildCode(server) : '暂未获取'}</dd></div>
        </dl>
        {status.key === 'unavailable' && (
          <Button block type="primary" icon={<ReloadOutlined aria-hidden="true" />} onClick={retry} loading={loading}>重新核对版本</Button>
        )}
      </section>
      <CopyVersionInfo text={supportText} />
    </>
  )
}
