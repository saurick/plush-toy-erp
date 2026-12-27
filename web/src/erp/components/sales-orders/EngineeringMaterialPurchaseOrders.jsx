import React, { useMemo } from 'react'
import { Button, Space, Typography } from 'antd'
import { useLocation } from 'react-router-dom'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { MaterialRequestStatus } from '../../../common/consts/statuses.generated.mjs'
import { usePurchaseOrderContractPrint } from '../purchase-orders/usePurchaseOrderContractPrint.mjs'
import { getEffectivePrintTemplateDefaults } from '../../utils/adminProfileSync.mjs'
import { MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY } from '../../utils/printWorkspace.js'
import { mobileBusinessRole } from '../../utils/businessTaskRoute.mjs'

export default function EngineeringMaterialPurchaseOrders({
  request,
  canPrint = false,
}) {
  const { adminProfile } = useBusinessPageContext() || {}
  const location = useLocation()
  const roleKey = mobileBusinessRole(location.pathname)
  const printTemplateDefaults = useMemo(
    () =>
      getEffectivePrintTemplateDefaults(
        adminProfile,
        MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY
      ),
    [adminProfile]
  )
  const { printPurchaseContracts, printingContract } =
    usePurchaseOrderContractPrint({
      printTemplateDefaults,
      customerKey: adminProfile?.effective_session?.customer?.key || '',
      accountKey: adminProfile?.id,
      configRevision: adminProfile?.effective_session?.config_revision || '',
    })
  const orders = request?.purchase_orders || []
  if (request?.status !== MaterialRequestStatus.APPROVED || orders.length === 0) return null
  return (
    <Space
      direction="vertical"
      size={8}
      style={{ width: '100%' }}
      aria-label="生成的采购订单"
    >
      <Typography.Text strong>
        已生成 {orders.length} 张采购订单（按供应商分单）
      </Typography.Text>
      {canPrint && !roleKey ? (
        <Button
          type="primary"
          loading={printingContract}
          onClick={() =>
            printPurchaseContracts(orders, { sourceLabel: request.order_no })
          }
        >
          打印本次采购合同
        </Button>
      ) : null}
      {orders.map((order) => (
        <Space key={order.id} wrap size={[12, 4]}>
          <Typography.Text>{order.purchase_order_no}</Typography.Text>
          <Typography.Text type="secondary">
            {order.supplier_name || '供应商名称未填写'}
          </Typography.Text>
        </Space>
      ))}
    </Space>
  )
}
