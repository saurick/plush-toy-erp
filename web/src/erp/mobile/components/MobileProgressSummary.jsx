import React, { useState } from 'react'
import MobileBottomSheet from '@/common/components/overlay/MobileBottomSheet.jsx'
import BusinessCopyButton from '../../components/business-list/BusinessCopyButton.jsx'
import { ProgressAttention } from '../../components/business-visualizations/ProgressCompactContent.jsx'
import MobileDetailHeader from './MobileDetailHeader.jsx'
import BusinessProgressSummary, { BusinessProgressHeader, ProgressBadges } from '../../components/business-visualizations/BusinessProgressSummary.jsx'
import MobileProgressRecentRecords from './MobileProgressRecentRecords.jsx'

export function MobileProgressHeader({ row, fallback, onBack }) {
  const [shownRow, setShownRow] = useState(null)
  const open = Boolean(row && shownRow === row)
  const number = row?.order_no?.trim()
  return (
    <>
      <MobileDetailHeader
        documentTitle
        title={number || fallback}
        backLabel="返回交付进度"
        onBack={onBack}
        trailing={row && (
          <span className="mobile-progress-tools">
            <BusinessCopyButton label={row.view === 'production' ? '生产单号' : '订单号'} value={number} />
            <ProgressBadges row={row} />
            <button
              type="button"
              className="mobile-progress-info-button"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-label="查看产品资料"
              onClick={() => setShownRow(row)}
            >
              资料
            </button>
          </span>
        )}
      />
      {row && (
        <MobileBottomSheet title={number || '产品资料'} open={open} onClose={() => setShownRow(null)}>
          <div className="mobile-progress-info">
            <BusinessProgressHeader row={row} mobile />
          </div>
        </MobileBottomSheet>
      )}
    </>
  )
}

export default function MobileProgressSummary({ data, onSelectSection, orderFocus }) {
  const { row, access, sections } = data
  const task = access.tasks
    ? sections.tasks?.find((item) => item.label === row.attention_task) ||
      sections.tasks?.[0]
    : null
  return (
    <>
      <section className="erp-progress-overview-attention" aria-label="当前关注">
        <ProgressAttention row={row} access={access} compact />
      </section>
      <BusinessProgressSummary
        row={row}
        access={access}
        sections={sections}
        onSelectSection={onSelectSection}
        orderFocus={orderFocus}
      />
      <MobileProgressRecentRecords task={task} canRead={access.tasks} />
    </>
  )
}
