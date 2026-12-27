import React from 'react'
import { CopyOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { showCopyFailure, showCopySuccess } from './copyFeedback.jsx'
import { copyTextToClipboard } from '../../utils/clipboard.mjs'

export async function copyWithFeedback(text, label, trigger, { failureMessage, preserveWhitespace, releaseFocus = false, messageApi } = {}) {
  try {
    await copyTextToClipboard(text, { preserveWhitespace })
    showCopySuccess(label, trigger, messageApi)
    return true
  } catch {
    showCopyFailure(failureMessage, messageApi)
    return false
  } finally {
    if (releaseFocus && document.activeElement === trigger) trigger.blur()
    else if (!releaseFocus && trigger?.isConnected && document.activeElement === document.body) trigger.focus({ preventScroll: true })
  }
}

export default function ClipboardCopyButton({ text, label, showLabel, className, failureMessage, preserveWhitespace, releasePointerFocus, messageApi, ...props }) {
  if (!text) return null
  const actionLabel = `复制${label}`
  return (
    <Button
      {...props}
      type="text"
      size="small"
      className={className}
      icon={<CopyOutlined aria-hidden="true" />}
      aria-label={actionLabel}
      title={actionLabel}
      onClick={(event) => {
        event.stopPropagation()
        copyWithFeedback(text, label, event.currentTarget, {
          failureMessage,
          preserveWhitespace,
          messageApi,
          releaseFocus: releasePointerFocus && event.detail > 0,
        })
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {showLabel ? actionLabel : null}
    </Button>
  )
}
