import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Input, Space, Tag } from 'antd'
import Table from '@/common/components/table/AppTable'
import { tableColumnsMinimumWidth } from '@/common/components/table/tableColumns.mjs'
import Select from '@/common/components/select/AppSelect'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import { BUSINESS_CURRENCY_OPTIONS } from '../../../common/consts/businessCurrency.mjs'
import {
  getPurchaseInvoiceCheck,
  savePurchaseInvoiceCheck,
} from '../../api/purchaseApi.mjs'
import { createSourceBusinessActionAttemptStore } from '../../utils/sourceBusinessAction.mjs'
import { numeric20Scale6Units } from '../../utils/numeric20Scale6.mjs'
import { invoiceAllocationKey } from '../../utils/purchaseReceiptMutation.mjs'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'

function blankAllocation(id) {
  return {
    receipt_item_id: id,
    invoice_no: '',
    quantity: '',
    unit_price: '',
    amount: '',
  }
}

export function invoicePayload(
  receiptID,
  revision,
  supplier,
  currency,
  drafts
) {
  const items = drafts.filter((item) =>
    [item.invoice_no, item.quantity, item.unit_price, item.amount].some((v) =>
      v.trim()
    )
  )
  if (!supplier.trim() || !currency || !items.length)
    { return { error: '请按发票填写销方、币种和至少一行分摊明细' } }
  const seen = new Set()
  for (const item of items) {
    const key = invoiceAllocationKey(item)
    if (
      !item.invoice_no.trim() ||
      [item.quantity, item.unit_price, item.amount].some(
        (text) => text.includes(',') || numeric20Scale6Units(text) == null
      ) ||
      numeric20Scale6Units(item.quantity) === '0'
    ) {
      return {
        error: '请填全发票号码、正数数量、非负单价与金额，数字最多保留六位小数',
      }
    }
    if (seen.has(key))
      { return { error: '同一张发票分到同一入库行的数量和金额请合并填写' } }
    seen.add(key)
  }
  return {
    receipt_id: receiptID,
    expected_revision: revision,
    invoice_supplier: supplier.trim(),
    invoice_currency: currency,
    items: items.map((item) => ({
      ...item,
      invoice_no: item.invoice_no.trim(),
      quantity: item.quantity.trim(),
      unit_price: item.unit_price.trim(),
      amount: item.amount.trim(),
    })),
  }
}

export default function PurchaseInvoiceCheckEditor({
  receiptID,
  canSave,
  onClose,
}) {
  const [check, setCheck] = useState(null)
  const [supplier, setSupplier] = useState('')
  const [currency, setCurrency] = useState('')
  const [drafts, setDrafts] = useState([])
  const [version, setVersion] = useState(0)
  const [latest, setLatest] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [unknown, setUnknown] = useState(false)
  const attempts = useRef(createSourceBusinessActionAttemptStore())
  const busy = useRef(false)
  const body = useRef(null)
  const writable = canSave && !version && !saving && !unknown && !loading

  function show(result, historical) {
    setError('')
    setCheck(result)
    if (!historical) setLatest(result.revision)
    setSupplier(result.invoice_supplier || '')
    setCurrency(result.invoice_currency || '')
    setDrafts(
      result.lines.flatMap((line) => {
        const entries = result.items.filter(
          (item) => item.receipt_item_id === line.receipt_item_id
        )
        return entries.length
          ? entries
          : [blankAllocation(line.receipt_item_id)]
      })
    )
    setDirty(false)
    setUnknown(false)
  }

  useEffect(() => {
    if (!receiptID) return undefined
    const controller = new AbortController()
    setLoading(true)
    setCheck(null)
    setError('')
    getPurchaseInvoiceCheck(
      { receipt_id: receiptID, ...(version ? { revision: version } : {}) },
      { signal: controller.signal }
    )
      .then((result) => {
        if (!controller.signal.aborted) show(result, version)
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          { setError(getActionErrorMessage(err, '读取三单核对')) }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [receiptID, version, retry])

  const save = React.useCallback(async () => {
    if (busy.current || !canSave || version || !check || !dirty || loading) return
    const payload = invoicePayload(
      receiptID,
      check.revision,
      supplier,
      currency,
      drafts
    )
    if (payload.error) return message.warning(payload.error)
    busy.current = true
    setSaving(true)
    let attempt
    try {
      attempt = attempts.current.prepare('invoice', payload)
      const result = await savePurchaseInvoiceCheck(attempt.params, check)
      show(result, false)
      attempts.current.settle('invoice', attempt)
      message.success('已保存本次核对，差异不影响付款')
    } catch (err) {
      if (attempt) setUnknown(attempts.current.settle('invoice', attempt, err))
      setError(getActionErrorMessage(err, '保存三单核对'))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }, [canSave, check, currency, dirty, drafts, loading, receiptID, supplier, version])

  const columns = [
    {
      title: '采购单与行',
      width: 135,
      render: (_, row) => `${row.order_no} · ${row.line_no}`,
    },
    { title: '材料', dataIndex: 'material', width: 120, render: (value) => value || '待核对' },
    { title: '单位', dataIndex: 'unit', width: 64, render: (value) => value || '—' },
    { align: 'right', title: '订购量', dataIndex: 'ordered', width: 74 },
    { align: 'right', title: '净入库', dataIndex: 'received', width: 74 },
    {
      align: 'right',
      title: '采购单价',
      width: 90,
      render: (_, row) => row.order_price ?? '待补价',
    },
    {
      align: 'right',
      title: '入库单价',
      width: 90,
      render: (_, row) => row.receipt_price ?? '待补价',
    },
    { align: 'right', title: '开票量', dataIndex: 'invoiced', width: 74 },
    { align: 'right', title: '分摊金额', dataIndex: 'invoice_amount', width: 90 },
    {
      title: '核对结果',
      width: 205,
      render: (_, row) =>
        dirty
          ? '待重新核对'
          : [...check.differences, ...row.differences].join('，') || (
          <Tag color="success">相符</Tag>
            ),
    },
  ]
  const invoiceColumns = [
    {
      title: '对应入库行',
      width: 186,
      render: (_, { line }) => `${line.order_no} · ${line.line_no} ${line.material}`,
    },
    {
      align: 'right',
      title: '净入库',
      key: 'received',
      width: 100,
      render: (_, { line }) => [line.received, line.unit].join(' ').trim() || '—',
    },
    {
      align: 'right',
      title: '单价',
      key: 'receipt_price',
      width: 112,
      render: (_, { line }) => line.receipt_price == null ? '待补价' : `${line.receipt_price} ${check.currency}`,
    },
    ...[
      ['invoice_no', '发票号码'],
      ['quantity', '本次开票量'],
      ['unit_price', '发票单价'],
      ['amount', '本次分摊金额'],
    ].map(([field, label]) => ({
      align: field === 'invoice_no' ? 'left' : 'right',
      title: label,
      width: field === 'invoice_no' ? 160 : 120,
      render: (_, entry, index) =>
        writable ? (
          <Input
            aria-label={`${label} ${index + 1}`}
            value={entry[field]}
            maxLength={field === 'invoice_no' ? 80 : 21}
            style={{ textAlign: field === 'invoice_no' ? 'left' : 'right' }}
            inputMode={field === 'invoice_no' ? 'text' : 'decimal'}
            onChange={(event) => {
              const { value } = event.target
              setDrafts((rows) =>
                rows.map((item, i) =>
                  i === index ? { ...item, [field]: value } : item
                )
              )
              setDirty(true)
            }}
          />
        ) : (
          entry[field] || '—'
        ),
    })),
    ...(writable
      ? [
          {
            title: '分票',
            width: 154,
            render: (_, entry, index) => (
              <Space>
                <Button
                  size="small"
                  onClick={() => {
                    setDrafts((rows) => [
                      ...rows.slice(0, index + 1),
                      blankAllocation(entry.receipt_item_id),
                      ...rows.slice(index + 1),
                    ])
                    setDirty(true)
                  }}
                >
                  加一张
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    const others = drafts.filter((_, i) => i !== index)
                    setDrafts(
                      others.some(
                        (row) => row.receipt_item_id === entry.receipt_item_id
                      )
                        ? others
                        : drafts.map((row, i) =>
                            i === index
                              ? blankAllocation(entry.receipt_item_id)
                              : row
                          )
                    )
                    setDirty(true)
                  }}
                >
                  移除
                </Button>
              </Space>
            ),
          },
        ]
      : []),
  ]
  const lines = new Map(check?.lines.map((line) => [line.receipt_item_id, line]))
  const readOnly = !canSave || Boolean(version)

  const close = React.useCallback(() => {
    setCheck(null)
    setVersion(0)
    setLatest(0)
    setSupplier('')
    setCurrency('')
    setDrafts([])
    setDirty(false)
    setError('')
    setLoading(true)
    onClose()
  }, [onClose])

  return (
    <BusinessFormPage
      open={Boolean(receiptID)}
      title={`采购三单核对${check ? ` · ${check.receipt_no}` : ''}`}
      inlineSections
      readOnly={readOnly}
      sectionBodyRef={body}
      loading={Boolean(receiptID) && loading}
      hasChanges={dirty}
      leaveBlockedReason={unknown ? '保存结果待核对。输入内容和原请求已保留，请重试原核对。' : ''}
      confirmLoading={saving}
      onCancel={close}
      okText={unknown ? '重试原核对' : '保存并核对'}
      okButtonProps={{ disabled: !check || !dirty, 'aria-busy': saving }}
      onOk={save}
      headerActions={check && (
        <Select
          aria-label="核对版本"
          allowClear={false /* 不可清空：必须明确查看当前记录或一个历史版本。 */}
          disabled={dirty || saving}
          value={version}
          options={[
            { value: 0, label: '当前入库与最新发票' },
            ...Array.from({ length: latest }, (_, i) => ({
              value: latest - i,
              label: `第 ${latest - i} 次核对`,
            })),
          ]}
          onChange={setVersion}
        />
      )}
      footerSummary={dirty && error && !unknown && <span role="alert">{error}</span>}
    >
      {error && !dirty && (
        <Alert
          showIcon
          type="error"
          message={error}
          action={<Button onClick={() => setRetry((n) => n + 1)}>重新读取</Button>}
        />
      )}
      {receiptID && loading && <span>正在读取入库明细…</span>}
      {check && (
        <>
          <BusinessFormSection title="采购与入库" layout="content">
            <Space direction="vertical" className="w-full">
              <Space wrap>
                <strong>{check.supplier_name} · {check.currency}</strong>
                {check.created_at > 0 && (
                  <span>
                    第 {check.revision} 次记录 ·{' '}
                    {new Date(check.created_at * 1000).toLocaleString('zh-CN')}
                  </span>
                )}
                <span>净入库已扣退货并计入数量调整。分批到货按本次核对，差异只提示，不拦付款。</span>
              </Space>
              <Table
                rowKey="receipt_item_id"
                size="small"
                pagination={false}
                columns={columns}
                dataSource={check.lines}
                scroll={{ x: tableColumnsMinimumWidth(columns), y: 'min(28dvh, 240px)' }}
              />
            </Space>
          </BusinessFormSection>
          <BusinessFormSection title="供应商发票" layout="content">
            <Space direction="vertical" className="w-full">
              <Space wrap>
                <span>发票销方</span>
                <Input
                  aria-label="发票销方"
                  placeholder="按票面填写销方名称"
                  value={supplier}
                  disabled={!writable}
                  onChange={(e) => {
                    setSupplier(e.target.value)
                    setDirty(true)
                  }}
                />
                <span>发票币种</span>
                <Select
                  aria-label="发票币种"
                  placeholder="发票币种"
                  options={BUSINESS_CURRENCY_OPTIONS}
                  value={currency || undefined}
                  disabled={!writable}
                  onChange={(value) => {
                    setCurrency(value)
                    setDirty(true)
                  }}
                />
                {writable && <span>合并开票只填分给本行的数量和金额。分票点“加一张”。空行不计入核对。</span>}
              </Space>
              <Table
                rowKey="entryKey"
                size="small"
                pagination={false}
                columns={invoiceColumns}
                sticky={{ getContainer: () => body.current.getScroller() }}
                dataSource={drafts.map((item, index) => ({
                  ...item,
                  entryKey: index,
                  line: lines.get(item.receipt_item_id),
                }))}
                scroll={{ x: tableColumnsMinimumWidth(invoiceColumns) }}
              />
            </Space>
          </BusinessFormSection>
        </>
      )}
    </BusinessFormPage>
  )
}
