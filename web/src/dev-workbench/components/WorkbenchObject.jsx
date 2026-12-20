import { useId, useState } from 'react'
import { Button } from 'antd'
import { EyeOutlined, LayoutOutlined } from '@ant-design/icons'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import BusinessDetailsModal from '@/erp/components/business-list/BusinessDetailsModal.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'

// 图、操作和详情共用调用方的当前对象。切换分栏不重挂画布，保留取景。
export default function WorkbenchObject({ label, heading, summary, actions, controls, footer, embedded = false, detail, children, className = '' }) {
  const detailsId = useId()
  const [split, setSplit] = useState(false)
  const [open, setOpen] = useState(false)
  const side = Boolean(split && detail && children)
  const bar = label || heading || summary || actions || detail ? (
    <WorkbenchToolbar
      surface={!embedded && !controls}
      className="erp-workbench-object__bar"
      tools={(
        <>
          {actions}
          {detail && children ? (
            <Button aria-pressed={split} icon={<LayoutOutlined aria-hidden />} onClick={() => setSplit(!split)}>
              {split ? '收起分栏' : '分栏'}
            </Button>
          ) : null}
          {detail && !side ? <Button icon={<EyeOutlined aria-hidden />} onClick={() => setOpen(true)}>查看详情</Button> : null}
        </>
      )}
    >
      {heading ? <header className="erp-dev-rule-heading"><h2>{heading}</h2></header> : <strong>当前操作</strong>}
      {label !== heading && <span className="erp-workbench-object__name" aria-live="polite">{label}</span>}
      {summary}
    </WorkbenchToolbar>
  ) : null
  const Controls = embedded ? 'div' : WorkbenchSurface
  return (
    <div className={`erp-workbench-object ${className}`.trim()}>
      {controls ? (
        <Controls {...(embedded ? { className: 'erp-workbench-stack' } : { kind: 'operations' })}>
          {controls}
          {bar}
        </Controls>
      ) : bar}
      {children && (
        <SplitLayout
          as={embedded ? 'div' : WorkbenchSurface}
          className="erp-workbench-object__workspace"
          data-split={side ? 'true' : undefined}
          resizable
          resizeRight
          label="调整当前对象详情宽度"
          controls={detailsId}
          storageKey="plush_dev_object_detail_width"
          initialRatio={0.35}
          min={260}
          minOther={580}
          stackAt={860}
          footer={footer}
        >
          <div className="erp-workbench-object__canvas">{children}</div>
          {side ? <aside id={detailsId} aria-label="当前对象详情" className="erp-workbench-object__details">{detail}</aside> : null}
        </SplitLayout>
      )}
      {open && detail ? <BusinessDetailsModal open title={label} onClose={() => setOpen(false)}>{detail}</BusinessDetailsModal> : null}
    </div>
  )
}
