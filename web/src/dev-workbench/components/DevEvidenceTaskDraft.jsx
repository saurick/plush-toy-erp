import { useState } from 'react'
import { Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'

export default function DevEvidenceTaskDraft({ task, text, primary = false, disabled = false }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ToolbarButton type={primary ? 'primary' : 'default'} disabled={disabled} onClick={() => setOpen(true)}>
        整理{task}任务
      </ToolbarButton>
      <AppPanel title={`${task}任务草稿`} open={open} onClose={() => setOpen(false)} destroyOnHidden>
        <Typography.Paragraph>根据当前读取的证据整理，仅供核对，未发送或执行。</Typography.Paragraph>
        <Typography.Paragraph copyable={{ text }}>
          {text.split('\n').map((line) => <span key={line}>{line}<br /></span>)}
        </Typography.Paragraph>
      </AppPanel>
    </>
  )
}
