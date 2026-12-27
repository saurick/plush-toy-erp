import React, { useState } from 'react'
import { Button } from 'antd'
import { CopyOutlined, MessageOutlined, ReloadOutlined } from '@ant-design/icons'
import { copyWithFeedback } from '@/common/components/feedback/ClipboardCopyButton.jsx'
import MobileMenuItem from '@/common/components/navigation/MobileMenuItem.jsx'
import { formatBuildCode } from '@/common/runtime/buildIdentity.mjs'
import BusinessTextArea from '../../components/business-list/BusinessTextArea.jsx'
import { accountFeedbackText } from '../utils/mobileAccount.mjs'

function CopyInformation({ text, label }) {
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

export function MobileFeedback({ identity: { status, supportText } }) {
  const [description, setDescription] = useState('')
  return (
    <>
      <section className="mobile-mine-card mobile-account-details">
        <strong>反馈给管理员</strong>
        <p>请写下操作步骤和看到的提示。请勿填写密码、验证码或客户资料。</p>
        <BusinessTextArea
          aria-label="问题描述"
          placeholder="例如，切换到仓库后，待办数量没有更新。"
          minRows={4}
          maxLength={300}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <div className="mobile-account-fact"><span>附带版本信息</span><strong>{status.systemVersion}</strong></div>
      </section>
      <CopyInformation label="反馈内容" text={accountFeedbackText(description, supportText)} />
      <p className="mobile-account-note">复制后可发给管理员。系统不会自动发送，离开本页后清空描述。</p>
    </>
  )
}

export function MobileFeedbackEntry({ navigation }) {
  return <MobileMenuItem data-mine-link="feedback" label="问题反馈" icon={<MessageOutlined aria-hidden="true" />} onClick={navigation.open('feedback')} />
}

export default function MobileSystemInfo({ navigation, identity: { status, web, server, retry, loading, supportText } }) {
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
      <CopyInformation label="版本信息" text={supportText} />
      <section className="mobile-mine-card mobile-mine-actions"><MobileFeedbackEntry navigation={navigation} /></section>
    </>
  )
}
