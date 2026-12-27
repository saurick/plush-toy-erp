import React, { useCallback, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import BusinessModal from '../business-list/BusinessModal.jsx'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { ProductionOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import { getProductionOrder, listProductionOrders } from '../../api/productionOrderApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import { PRODUCTION_ORDER_STATUS_META } from '../../utils/productionOrderModel.mjs'
import { isCostSourceOrder } from '../../utils/monthlyCostTrial.mjs'
import { BusinessDataTable, BusinessSearchInput } from '../business-list/BusinessListLayout.jsx'

const searchLimit = 12

export default function MonthlyCostOrderPicker({ month, trials, onClose, onSelect }) {
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const beginRequest = useLatestRequestCoordinator()

  const search = useCallback(async (value) => {
    const request = beginRequest('production-order')
    setResults(null)
    setFailure('')
    setBusy(false)
    const term = value.trim()
    if (!term) {
      request.finish()
      return
    }
    setBusy(true)
    try {
      const pages = await Promise.all([ProductionOrderStatus.RELEASED, ProductionOrderStatus.CLOSED].map((status) =>
        listProductionOrders({ keyword: term, status, lifecycle_scope: 'all', limit: searchLimit, offset: 0 }, { signal: request.signal })
      ))
      if (request.isCurrent()) {
        setResults({
          orders: pages.flatMap((page) => page.production_orders).filter((order) => isCostSourceOrder(order, month)),
          truncated: pages.some((page) => page.total > page.production_orders.length),
        })
      }
    } catch (error) {
      if (request.isCurrent()) setFailure(getPageLoadErrorMessage(error, '查询生产订单'))
    } finally {
      if (request.isCurrent()) setBusy(false)
      request.finish()
    }
  }, [beginRequest, month])

  async function select(id) {
    const request = beginRequest('production-order')
    setBusy(true)
    setFailure('')
    try {
      const { order, items } = await getProductionOrder(id, { signal: request.signal })
      if (!request.isCurrent()) return
      if (!isCostSourceOrder(order, month)) {
        setFailure('该生产订单在所选月份尚未发布，或当前状态已不可参与试算。请重新查询。')
        return
      }
      onSelect({
        id: order.id,
        orderNo: order.order_no,
        sourceStatus: order.status,
        releasedAt: order.released_at,
        product: [...new Set(items.map(({ product_name_snapshot }) => product_name_snapshot).filter(Boolean))].join('、'),
        amounts: {},
        references: {},
      })
    } catch (error) {
      if (request.isCurrent()) setFailure(getPageLoadErrorMessage(error, '读取生产订单'))
    } finally {
      if (request.isCurrent()) setBusy(false)
      request.finish()
    }
  }

  const columns = [
    { title: '生产订单号', dataIndex: 'order_no', width: 164 },
    { title: '订单状态', dataIndex: 'status', width: 104, render: (status) => PRODUCTION_ORDER_STATUS_META[status].label },
    {
      title: '选择',
      key: 'select',
      width: 116,
      render: (_, order) => trials.some(({ id }) => id === order.id)
        ? '已纳入'
        : <Button type="link" disabled={busy} aria-label={`选择 ${order.order_no}`} onClick={() => select(order.id)}>选择</Button>,
    },
  ]

  return (
    <BusinessModal open title={`添加工单 · ${month}`} width={620} footer={null} onCancel={onClose}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <BusinessSearchInput
          autoFocus
          aria-label="查询生产订单"
          value={keyword}
          placeholder="输入生产订单号"
          onChange={(event) => setKeyword(event.target.value)}
          onSearch={search}
        />
        {failure && <Alert type="warning" showIcon message={failure} />}
        {results?.truncated && <Alert type="info" message="请输入更完整的生产订单号缩小结果。" />}
        <BusinessDataTable
          rowKey="id"
          columns={columns}
          dataSource={results?.orders || []}
          loading={busy}
          pagination={false}
          emptyDescription={results ? '没有可纳入该月份的已发布或已关闭工单' : '按生产订单号查找已发布的工单'}
        />
      </Space>
    </BusinessModal>
  )
}
