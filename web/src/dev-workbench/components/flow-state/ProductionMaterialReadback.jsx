import { useEffect, useId, useRef, useState } from 'react'
import { Alert, Input, Space } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth'
import { RpcErrorCode } from '@/common/consts/errorCodes.js'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  PRODUCTION_ORDER_STATUS_META,
  PRODUCTION_WIP_STATUS_META,
  currentProductionWipOperation,
} from '@/erp/utils/productionReadback.mjs'
import { readProductionOrderReadback, readProductionSupplyReceipt } from './productionMaterialReadback.mjs'

const idle = { status: 'idle' }
const emptyFields = { order: '', receipt: '' }

const columns = [
  {
    title: '物料',
    key: 'material',
    render: (_, row) => [row.material_code, row.material_name].filter(Boolean).join(' · '),
  },
  { title: '单位', dataIndex: 'unit_name' },
  {
    title: '可领库存',
    dataIndex: 'issuable_quantity',
    align: 'right',
    render: (quantity) => quantity ?? '待核对',
  },
  {
    title: '还缺',
    dataIndex: 'shortage_quantity',
    align: 'right',
    render: (quantity) => quantity ?? '待核对',
  },
  { title: '还需领', dataIndex: 'remaining_quantity', align: 'right' },
  { title: '计划需求', dataIndex: 'planned_quantity', align: 'right' },
  { title: '已领及已发', dataIndex: 'issued_quantity', align: 'right' },
]

function WipReadback({ wip, error }) {
  const notConnected = [RpcErrorCode.JSONRPC_UNKNOWN_URL, RpcErrorCode.UNKNOWN_METHOD].includes(error?.code)
  return (
    <section className="erp-dev-reading-section" aria-label="在制批次与工序">
      <h3>在制批次与工序</h3>
      {error ? (
        <Alert type="warning" showIcon message={notConnected ? 'ERP 在制查询尚未接通。' : getActionErrorMessage(error, '读取在制批次与工序')} />
      ) : wip ? (
        <AppTable
          size="small"
          rowKey="id"
          columns={[
              { title: '批次', dataIndex: 'batch_no' },
              { title: '工序', key: 'operation', render: (_, batch) => currentProductionWipOperation(wip, batch)?.process_name_snapshot ?? '待核对' },
              { title: '状态', dataIndex: 'status', render: (status) => PRODUCTION_WIP_STATUS_META[status]?.label ?? '待核对' },
            ]}
          dataSource={wip.batches}
          pagination={false}
          locale={{ emptyText: '当前生产单未读到在制批次' }}
        />
      ) : <p>生产单状态待核对。</p>}
    </section>
  )
}

function ReadbackDetail({ result }) {
  const { order, preparation, preparationError, wip, wipError, supply, supplyError } = result
  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <section className="erp-dev-reading-section" aria-label="生产单">
        <h3>生产单 · {order.order_no}</h3>
        <Space wrap>
          <span>{PRODUCTION_ORDER_STATUS_META[order.status]?.label ?? '状态待核对'} · 单据版本 {order.version}</span>
          <span>生产单 #{order.id}</span>
        </Space>
        <p>齐套与工序分别读取，可能反映不同时间的状态。</p>
      </section>
      <section className="erp-dev-reading-section" aria-label="生产单物料齐套结果">
        <h3>物料齐套</h3>
        {preparationError ? (
          <Alert type="warning" showIcon message={getActionErrorMessage(preparationError, '核对生产单物料齐套')} />
        ) : preparation ? (
          <>
            {preparation.inventory_scope === 'NONE' && <Alert type="warning" showIcon message="当前账号没有可核对的库存范围" />}
            {preparation.unknown_reason === 'REQUIREMENTS_NEED_REVIEW' ? (
              <Alert type="warning" showIcon message="当前用料需求或领料来源待复核" />
            ) : preparation.state === 'UNKNOWN' && preparation.inventory_scope !== 'NONE' && (
              <Alert type="warning" showIcon message="当前物料齐套状态待核对" />
            )}
            <AppTable
              size="small"
              rowKey={(row) => `${row.material_id}:${row.unit_id}`}
              columns={columns}
              dataSource={preparation.items}
              pagination={false}
              scroll={{ x: 580 }}
              locale={{ emptyText: preparation.state === 'NOT_REQUIRED' ? '该生产单无需备料' : '当前单据没有可显示的用料明细' }}
            />
          </>
        ) : <p>物料齐套仅在生产单处于已发布状态时可核对。</p>}
      </section>
      <WipReadback wip={wip} error={wipError} />
      {supplyError && <Alert type="warning" showIcon message={supplyError} />}
      {supply && (
        <section className="erp-dev-reading-section" aria-label="采购入库流水">
          <h3>采购入库流水 · {supply.receipt.receipt_no}</h3>
          <span>收货单 #{supply.receipt.id}</span>
          {supply.rows.length > 0 ? (
            <ul>
              {supply.rows.map((row) => (
                <li key={row.id}>
                  {row.materialName} · 入库 {row.quantity} {row.unitName} · 流水 #{row.id} · 收货行 #{row.source_line_id}
                  {row.lot_id ? ` · 库存批次 #${row.lot_id}` : ' · 库存批次待核对'}
                </li>
              ))}
            </ul>
          ) : <p>当前账号未读到这张收货单中与生产用料匹配的入库流水。</p>}
          {supply.hasMore && <p>此处核对当前页流水，完整记录请在库存页面查看。</p>}
          <p>收货流水按物料和单位对照。齐套结果按当前账号可见的共享库存计算。</p>
        </section>
      )}
    </Space>
  )
}

export default function ProductionMaterialReadback() {
  const orderInput = useId()
  const receiptInput = useId()
  const pending = useRef(null)
  const [fields, setFields] = useState(emptyFields)
  const [result, setResult] = useState(idle)

  useEffect(() => {
    let token = getToken()
    const reset = () => {
      const next = getToken()
      if (next === token) return
      token = next
      pending.current?.abort()
      setFields(emptyFields)
      setResult(idle)
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
    window.addEventListener('storage', reset)
    return () => {
      pending.current?.abort()
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
      window.removeEventListener('storage', reset)
    }
  }, [])

  const change = (field, value) => {
    pending.current?.abort()
    setResult(idle)
    setFields((current) => ({ ...current, [field]: value }))
  }

  const submit = async (event) => {
    event.preventDefault()
    pending.current?.abort()
    const orderRef = fields.order.trim()
    if (!orderRef) return
    if (!getToken()) {
      setResult({ status: 'login' })
      return
    }
    const controller = new AbortController()
    pending.current = controller
    const options = { signal: controller.signal }
    setResult({ status: 'loading' })
    try {
      const data = await readProductionOrderReadback(orderRef, options)
      if (controller.signal.aborted) return
      let supply
      let supplyError
      const receiptRef = fields.receipt.trim()
      if (receiptRef) {
        if (!data.preparation || (data.preparation.state === 'UNKNOWN' && !data.preparation.items.length)) {
          supplyError = '读取到用料需求后可对照采购入库流水。'
        } else {
          try {
            supply = await readProductionSupplyReceipt(receiptRef, data.preparation, options)
          } catch (error) {
            if (controller.signal.aborted) return
            supplyError = getActionErrorMessage(error, '核对采购入库流水')
          }
        }
      }
      if (!controller.signal.aborted) setResult({ status: 'ready', ...data, supply, supplyError })
    } catch (error) {
      if (!controller.signal.aborted) {
        setResult({ status: 'error', message: getActionErrorMessage(error, '核对同一张生产单') })
      }
    }
  }

  const loading = result.status === 'loading'
  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <form onSubmit={submit}>
        <Space wrap align="end">
          <div>
            <label htmlFor={orderInput}>生产单号或 ID</label>
            <Input id={orderInput} value={fields.order} onChange={(event) => change('order', event.target.value)} autoComplete="off" maxLength={100} />
          </div>
          <div>
            <label htmlFor={receiptInput}>采购收货单号或 ID（选填）</label>
            <Input id={receiptInput} value={fields.receipt} onChange={(event) => change('receipt', event.target.value)} autoComplete="off" maxLength={100} />
          </div>
          <ToolbarButton htmlType="submit" type="primary" loading={loading} disabled={!fields.order.trim()}>
            {['ready', 'error'].includes(result.status) ? '重新核对' : '读取 ERP 记录'}
          </ToolbarButton>
        </Space>
      </form>
      {loading && <p role="status">正在读取 ERP 生产单及相关记录…</p>}
      {result.status === 'login' && (
        <Space wrap role="alert">
          <span>登录后可查询当前账号可见的单据。</span>
        </Space>
      )}
      {result.status === 'error' && <Alert type="error" showIcon message={result.message} />}
      {result.status === 'ready' && <ReadbackDetail result={result} />}
    </Space>
  )
}
