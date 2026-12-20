import BusinessAttachmentModalButton from '../../components/business-list/BusinessAttachmentModalButton.jsx'

export default function MobileTaskAttachments({ task, canManage = false, busy = false, compact = false }) {
  if (!task?.id) return null
  return (
    <BusinessAttachmentModalButton
      ownerType="workflow_task"
      ownerId={task.id}
      ownerVersion={task.version}
      buttonText={compact ? '附件' : '任务附件'}
      countLabel={compact ? '附件' : '任务附件'}
      emptyUploadLabel={compact ? '添加附件' : '添加任务附件'}
      emptyReadLabel={compact ? '查看附件' : '查看任务附件'}
      modalTitle="任务附件"
      panelTitle="任务附件"
      description={canManage ? '上传照片、异常截图或处理凭证。' : '查看照片、异常截图或处理凭证。'}
      canUpload={canManage}
      canWithdraw={canManage}
      disabled={busy}
      disabledReason="任务正在提交，请稍候"
      showAttachmentCount
      buttonProps={{ type: compact ? 'link' : 'default', className: compact ? 'workflow-material-check__attachment' : 'mobile-detail-attachment-button', 'data-testid': 'mobile-task-attachment-action', size: 'middle' }}
    />
  )
}
