import React from 'react'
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
  return (
    <section className="erp-purchase-receipt-guide" aria-label="采购收货对应步骤">
      <header>
        <h2>采购收货对应步骤</h2>
        <p>研发控制台 › 建模工作台 › 业务场景 › 全部步骤</p>
      </header>

      <div className="erp-purchase-receipt-guide__cards">
        {guides.map(({ label, detail: summary, step }) => (
          <article
            className="erp-purchase-receipt-guide__card"
            key={step.key}
          >
            <div>
              <h3>{label}</h3>
              <p>{summary}</p>
            </div>
            <div className="erp-purchase-receipt-guide__reference">
              <p>{step.chain.label}</p>
            </div>
            <BusinessStepFlow
              input={step.input.label}
              action={step.label}
              result={step.result.label}
              role={step.responsibility.ownerPoolKeys.map((role) => getRoleDisplayName(role)).join('、') || '系统'}
              domain={step.domain}
              type={step.responsibility.responsibilityMode === 'system' ? 'system' : 'business_action'}
            />
            {step.condition && <p>{step.condition}</p>}
          </article>
        ))}
      </div>

    </section>
  )
}
