import React from 'react'
import { Alert, Button } from 'antd'
import ProductionExceptionDecisionPanel from '../components/production-exceptions/ProductionExceptionDecisionPanel.jsx'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import { canReadProductionExceptionDecisions } from '../utils/productionRecordViews.mjs'

export default function ProductionExceptionsPage() {
  const navigate = useBusinessNavigate()
  const { adminProfile } = useBusinessPageContext() || {}
  if (canReadProductionExceptionDecisions(adminProfile)) {
    return <ProductionExceptionDecisionPanel adminProfile={adminProfile} />
  }
  return (
    <Alert
      type="info"
      showIcon
      message="当前账号可在任务管理处理获准的审批事项。"
      action={<Button onClick={() => navigate('/erp/task-board?mode=approval')}>前往任务管理</Button>}
    />
  )
}
