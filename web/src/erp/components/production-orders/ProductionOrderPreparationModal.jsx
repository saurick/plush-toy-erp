import React, { useEffect, useState } from 'react'
import { Alert, Button, Space, Typography } from 'antd'
import ProductionMaterialShortage from '../business-visualizations/ProductionMaterialShortage.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'
import { BusinessDataTable } from '../business-list/BusinessListLayout.jsx'
import { getProductionOrderPreparation } from '../../api/productionOrderApi.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

const columns = [
  {
    title: '物料',
    key: 'material',
    copyable: { label: '材料编码', dataIndex: 'material_code' },
    width: 180,
    render: (_, row) => [row.material_code, row.material_name].filter(Boolean).join(' · '),
  },
  { align: 'center', title: '单位', dataIndex: 'unit_name', width: 64 },
  {
    title: '还缺',
    dataIndex: 'shortage_quantity',
    align: 'right',
    width: 76,
    render: (value) => value && value !== '0' ? <Typography.Text strong type="danger">{value}</Typography.Text> : value ?? '待核对',
  },
  { title: '还需领', dataIndex: 'remaining_quantity', align: 'right', width: 76 },
  { title: '可领库存', dataIndex: 'issuable_quantity', align: 'right', width: 84, render: (value) => value ?? '待核对' },
  { title: '计划需求', dataIndex: 'planned_quantity', align: 'right', width: 84 },
  { title: '已领及已发', dataIndex: 'issued_quantity', align: 'right', width: 92 },
]

function preparationSummary(data) {
  const assigned = data.inventory_scope === 'ASSIGNED'
  switch (data.state) {
    case 'NOT_REQUIRED': return { type: 'info', message: '该订单没有待核对的物料需求' }
    case 'ISSUED': return { type: 'success', message: '已领齐计划需求' }
    case 'ENOUGH': return { type: 'success', message: assigned ? '可见仓库库存够领' : '当前合格库存够领' }
    case 'SHORT': return { type: 'warning', message: assigned ? '可见仓库有缺料' : '当前库存有缺料' }
    case 'UNKNOWN': return {
      type: 'warning',
      message: data.unknown_reason === 'REQUIREMENTS_NEED_REVIEW'
        ? '当前用料需求或领料来源待复核' : '当前账号没有可核对的库存范围',
    }
    default: return { type: 'warning', message: '暂无法判断物料是否齐套' }
  }
}

export default function ProductionOrderPreparationModal({ order, onCancel }) {
  const [refresh, setRefresh] = useState(0)
  const [request, setRequest] = useState(null)
  const orderID = order?.id
  const orderVersion = order?.version
  const key = orderID ? `${orderID}:${orderVersion}:${refresh}` : ''
  useEffect(() => {
    if (!key) return undefined
    const controller = new AbortController()
    getProductionOrderPreparation(orderID, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setRequest({ key, data })
      },
      (error) => {
        if (!controller.signal.aborted) setRequest({ key, error: getActionErrorMessage(error, '查询物料齐套') })
      }
    )
    return () => controller.abort()
  }, [key, orderID])
  const current = request?.key === key ? request : null
  const data = current?.data
  const loading = Boolean(key && !current)
  return (
    <BusinessModal
      open={Boolean(order)}
      title={`物料齐套${order?.order_no ? ` · ${order.order_no}` : ''}`}
      width={960}
      onCancel={onCancel}
      footer={[
        <Button key="refresh" onClick={() => setRefresh((value) => value + 1)} loading={loading}>重新核对</Button>,
        <Button key="close" onClick={onCancel}>关闭</Button>,
      ]}
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {current?.error ? <Alert showIcon type="error" message={current.error} /> : null}
        {data ? <Alert showIcon {...preparationSummary(data)} /> : null}
        {data?.inventory_scope === 'ASSIGNED' ? <div>可领量和缺量仅统计当前账号可见的仓库。</div> : null}
        {data?.inventory_scope === 'NONE' && data.state === 'ISSUED' ? <div>领料记录显示已领齐。当前账号无库存读权。</div> : null}
        {data && <ProductionMaterialShortage data={data} />}
        {data?.items?.length || loading ? (
          <BusinessDataTable
            rowKey={(row) => `${row.material_id}:${row.unit_id}`}
            loading={loading}
            columns={columns}
            dataSource={data?.items || []}
            pagination={false}
            scroll={{ x: 656 }}
          />
        ) : null}
        {data?.items?.length > 0 && data.inventory_scope !== 'NONE' ? <div>按同物料、同单位合计合格批次库存。领料时仍会核对所选批次的实时库存。</div> : null}
      </Space>
    </BusinessModal>
  )
}
