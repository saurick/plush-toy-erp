import React from 'react'
import { createPortal } from 'react-dom'
import { Spin } from 'antd'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import { factModuleByPath, sharedPageByPath } from '../../businessPageComponents.mjs'
import { BUSINESS_ROUTE_PATHS } from '../../utils/masterDataOrderView.mjs'
import { isEngineeringMaterialTask } from '../../utils/engineeringMaterialTask.mjs'
import WorkflowTaskMaterialForm from './WorkflowTaskMaterialForm.jsx'
import WorkflowTaskReceiptReplacementForm from './WorkflowTaskReceiptReplacementForm.jsx'

const Receipts = lazyWithDynamicImportRetry(() => import('../../pages/PurchaseReceiptsPage.jsx'))
const ProductionExceptions = lazyWithDynamicImportRetry(() => import('../production-exceptions/ProductionExceptionDecisionPanel.jsx'))
const PaymentEntry = lazyWithDynamicImportRetry(() => import('../../mobile/components/MobileTaskPaymentAction.jsx'))

const PAGES = new Map([
  ...sharedPageByPath,
  [BUSINESS_ROUTE_PATHS.purchaseReceipts, Receipts],
  [BUSINESS_ROUTE_PATHS.productionExceptions, ProductionExceptions],
])

export default function WorkflowTaskBusinessPage() {
  const context = useBusinessPageContext()
  const { information, sourceOnly, mode, task } = context.taskBusiness
  const Page = PAGES.get(context.taskFormPath)
  const moduleKey = factModuleByPath.get(context.taskFormPath)
  const loading = sourceOnly && information?.host
    ? createPortal(<AppEmpty variant="inline" state="loading" description="正在读取来源单据…" />, information.host)
    : <Spin />
  if (sourceOnly && !Page && information?.host) {
    return createPortal(<AppEmpty variant="inline" description="此来源单据的详情入口暂不可用" />, information.host)
  }
  if (!sourceOnly && isEngineeringMaterialTask(task) && mode === 'source') return <WorkflowTaskMaterialForm />
  if (!sourceOnly && task.task_group === 'handoff_receipt_replacement' && mode === 'source') return <WorkflowTaskReceiptReplacementForm />
  return (
    <React.Suspense fallback={loading}>
      {mode === 'payment' ? <PaymentEntry task={task} profile={context.adminProfile} />
        : Page ? <Page key={context.taskFormScope} {...(moduleKey ? { moduleKey } : {})} {...(Page === ProductionExceptions ? { adminProfile: context.adminProfile } : {})} /> : <p>当前任务的业务资料暂不可用，请重新读取任务。</p>}
    </React.Suspense>
  )
}
