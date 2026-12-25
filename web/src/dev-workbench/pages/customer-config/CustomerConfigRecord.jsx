import { Grid } from 'antd'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { recordDetailRow } from '@/erp/components/business-list/RecordDetailLayout.jsx'

// 拖选字段键和声明值时保留复制行为。右栏和窄屏弹窗都沿用 dialog 语义。
export function configRecordRow(expanded, open, close) {
  const row = recordDetailRow({ wide: false }, expanded, (trigger) => {
    trigger.focus({ preventScroll: true })
    open()
  })
  return {
    ...row,
    className: 'erp-dev-customer-record',
    'aria-selected': expanded,
    onKeyDown(event) {
      if (event.key === 'Escape' && event.target === event.currentTarget) {
        close()
        return
      }
      row.onKeyDown(event)
    },
  }
}

export function CustomerConfigRecord({ title, onClose, children }) {
  const { xl } = Grid.useBreakpoint()
  return (
    <AppPanel
      title={title}
      open={Boolean(title)}
      standalone={!xl}
      width={880}
      sidePanel={{ purpose: 'customer-config-record', minOther: 800, min: 380 }}
      closable={{ placement: 'end', 'aria-label': '关闭详情' }}
      rootClassName="erp-dev-tool-page erp-dev-customer-dialog"
      destroyOnHidden
      onClose={onClose}
    >
      <div className="erp-workbench-stack erp-dev-customer-record-body">{children}</div>
    </AppPanel>
  )
}
