import React, { useEffect, useId, useRef, useState } from 'react'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import BusinessStepFlow from '@/common/components/diagram/BusinessStepFlow.jsx'
import { PURCHASE_RECEIPT_STEPS } from '@/common/consts/purchaseReceiptSteps.mjs'
import { getRoleDisplayName } from '../../utils/roleKeys.mjs'
import './purchaseReceiptPageGuide.css'

const guides = [
  { label: '登记实收', detail: '仓库登记实际到货数量。', step: PURCHASE_RECEIPT_STEPS.receive },
  { label: '待质检', detail: '系统按收货行建立待检记录。', step: PURCHASE_RECEIPT_STEPS.inspect },
  { label: '确认材料入库', detail: '仓库确认已获准接收且尚未入库的明细。', step: PURCHASE_RECEIPT_STEPS.post },
  { label: '拒收待处置', detail: '采购根据未入库的拒收行建处置单。', step: PURCHASE_RECEIPT_STEPS.reject },
]

export default function PurchaseReceiptPageGuide() {
  const [active, setActive] = useState(null)
  const detail = useRef(null)
  const detailId = useId()

  useEffect(() => {
    if (active) detail.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <section className="erp-purchase-receipt-guide" aria-label="采购收货对应步骤">
      <header>
        <h2>采购收货对应步骤</h2>
        <p>效能工作台 › 流程探索 › 步骤明细</p>
      </header>

      <div className="erp-purchase-receipt-guide__cards">
        {guides.map(({ label, detail: summary, step }) => (
          <article
            className="erp-purchase-receipt-guide__card"
            key={step.key}
            data-selected={active === step || undefined}
          >
            <div>
              <h3>{label}</h3>
              <p>{summary}</p>
            </div>
            <div className="erp-purchase-receipt-guide__reference">
              <p>{step.chain.label}</p>
              <Button
                type="link"
                iconPosition="end"
                icon={active === step ? <UpOutlined aria-hidden="true" /> : <DownOutlined aria-hidden="true" />}
                aria-expanded={active === step}
                aria-controls={detailId}
                onClick={() => setActive((current) => current === step ? null : step)}
              >
                {step.label}
              </Button>
            </div>
          </article>
        ))}
      </div>

      <div id={detailId} hidden={!active}>
        {active && (
          <section className="erp-purchase-receipt-guide__detail" ref={detail} aria-label="步骤明细">
            <h3>步骤明细</h3>
            <BusinessStepFlow
              input={active.input.label}
              action={active.label}
              result={active.result.label}
              role={active.responsibility.ownerPoolKeys.map((role) => getRoleDisplayName(role)).join('、') || '系统'}
              domain={active.domain}
              type={active.responsibility.responsibilityMode === 'system' ? 'system' : 'business_action'}
            />
            {active.condition && <p>{active.condition}</p>}
          </section>
        )}
      </div>
    </section>
  )
}
