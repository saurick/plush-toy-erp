import React, { useEffect, useId, useState } from 'react'
import { Button, Flex, Space, Tag } from 'antd'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { chainStepAuditURL, readChainAuditReport, readChainVerificationBatches } from '../../config/devBusinessChainVerification.mjs'
import { chainAuditStepKeysWithEvidence } from '../../config/devBusinessChainAudit.mjs'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import SceneVerification from './SceneVerification.jsx'
import { NodeFlow } from './BusinessNodeFlow.jsx'
import './purchaseFlowReceipt.css'
import { WorkbenchNotice } from '../WorkbenchPattern.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { PURCHASE_RECEIPT_STEPS, PURCHASE_RECEIPT_CHAINS } from '@/common/consts/purchaseReceiptSteps.mjs'

export const purchaseScenes = [PURCHASE_RECEIPT_CHAINS.inbound.key, PURCHASE_RECEIPT_CHAINS.rejection.key, 'purchase_posting_corrections']

function ReceiptOrigins({ steps, selected, onSelect }) {
  const jump = (key, label) => (
    <Button
      size="small"
      disabled={!steps.some((step) => step.key === key)}
      aria-pressed={selected.key === key}
      type={selected.key === key ? 'primary' : 'default'}
      onClick={() => onSelect(key)}
    >
      {label}
    </Button>
  )
  return (
    <Flex wrap gap="large" role="group" aria-label="两种采购来源与共同交接">
      <Space wrap>
        <strong>到货实点</strong>
        {jump(PURCHASE_RECEIPT_STEPS.receive.key, '独立采购获批')}
        <span>或</span>
        {jump('purchase_order:creates_fact_draft:purchase_receipt', '用料生成已批准')}
      </Space>
      <Space wrap>
        <strong>按收货行接续</strong>
        {jump(PURCHASE_RECEIPT_STEPS.inspect.key, '逐行待检')}
        <span>→</span>
        {jump('purchase_quality:posts_fact:purchase_accepted', '检验合格')}
        <span>→</span>
        {jump(PURCHASE_RECEIPT_STEPS.post.key, '确认入库')}
      </Space>
    </Flex>
  )
}

// Read one published batch at a time. A later partial run cannot borrow
// individual results from a previous order or a rules-only batch.
export default function PurchaseFlowReceipt({ chainKey, onOpenVerification }) {
  const indexId = useId()
  const [reload, setReload] = useState(0)
  const [batches, setBatches] = useState([])
  const [batch, setBatch] = useState('')
  const [data, setData] = useState(null)
  const [chain, setChain] = useState(chainKey)
  const [focus, setFocus] = useState('')
  const [error, setError] = useState('')
  const [empty, setEmpty] = useState(false)
  useEffect(() => {
    const job = new AbortController()
    setError('')
    setBatch('')
    setData(null)
    setEmpty(false)
    readChainVerificationBatches({ signal: job.signal }).then((index) => {
      if (job.signal.aborted) return
      const candidates = index.filter((b) => b.status === 'ready' && b.id.startsWith('purchase-e2e-') &&
        purchaseScenes.every((key) => b.chainKeys.includes(key))).sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt))
      setBatches(candidates)
      setEmpty(!candidates.length)
      setBatch(candidates[0]?.id || '')
    }).catch(() => { if (!job.signal.aborted) setError('采购批次清单暂时无法读取。') })
    return () => job.abort()
  }, [reload])
  useEffect(() => {
    if (!batch) return
    const job = new AbortController()
    setError('')
    readChainAuditReport({ batch, signal: job.signal }).then((value) => {
      if (job.signal.aborted) return
      if (!purchaseScenes.every((key) => value.report.chains.some((row) => row.key === key))) throw new Error()
      setData(value)
    }).catch(() => { if (!job.signal.aborted) setError('本批次缺少完整的采购链路报告。') })
    return () => job.abort()
  }, [batch])
  if (error || empty) {
    return (
      <WorkbenchNotice
        tone={error ? 'error' : 'info'}
        title={error || '本机尚无采购岗位与分支实测批次'}
        action={<Button onClick={() => setReload((v) => v + 1)}>重新读取</Button>}
      />
    )
  }
  if (!data || batch !== data.batch) return <p role="status">读取采购实测记录…</p>
  const { report, files } = data
  const checked = chainAuditStepKeysWithEvidence(report, files)
  const verified = (key, step) => step.status === 'passed' && checked[key]?.includes(step.key)
  const current = report.chains.find((c) => c.key === chain)
  const selected = current.steps.find((step) => step.key === focus) || current.steps[0]
  const passed = current.steps.filter((step) => verified(chain, step)).length
  return (
    <Flex vertical gap="middle">
      <Flex align="center" gap="middle" wrap>
        <AppSelect
          aria-label="采购试跑批次"
          label="隔离批次"
          value={batch}
          allowClear={false /* 不可清空：每个结果只对应一个批次。 */}
          onChange={setBatch}
          options={batches.map((b) => ({ value: b.id, label: new Date(b.generatedAt).toLocaleString('zh-CN', { hour12: false }) }))}
        />
        <DevReadingLink to={chainStepAuditURL(chain, '', batch)} fromLabel="采购试跑">完整证据与适用范围</DevReadingLink>
      </Flex>
      <Space wrap>
        {report.chains.filter((c) => purchaseScenes.includes(c.key)).map((c) => (
          <Button key={c.key} aria-pressed={chain === c.key} type={chain === c.key ? 'primary' : 'default'} onClick={() => { setChain(c.key); setFocus('') }}>
            {c.label} {c.steps.filter((s) => verified(c.key, s)).length} / {c.steps.length}
          </Button>
        ))}
      </Space>
      {chain === PURCHASE_RECEIPT_CHAINS.inbound.key && (
        <ReceiptOrigins steps={current.steps} selected={selected} onSelect={setFocus} />
      )}
      <SplitLayout
        className="erp-receipt-check"
        role="region"
        aria-label="采购分支实测"
        resizable
        label="调整采购核对步骤宽度"
        controls={indexId}
        storageKey="plush_dev_receipt_steps_width"
        initial={(width) => width / 3}
        min={360}
        minOther={458}
      >
        <div id={indexId} className="erp-receipt-check__index">
          <div className="erp-receipt-check__counts">
            <strong>已核对 {passed} / {current.steps.length}</strong>
            <progress aria-label="本链已通过" value={passed} max={current.steps.length} />
          </div>
          <table aria-label="本批登记步骤" data-table-lines="appearance">
            <tbody>{current.steps.map((s, i) => (
              <tr key={s.key} data-active={s === selected}>
                <th scope="row">
                  <button type="button" aria-pressed={s === selected} onClick={() => setFocus(s.key)}>
                    <small>{String(i + 1).padStart(2, '0')}</small>
                    <strong>
                      {current.steps.some((other) => other.key !== s.key && other.label === s.label) && `${s.fromLabel} · `}
                      {s.label}
                    </strong>
                    <Tag color={verified(chain, s) ? 'green' : 'orange'}>{verified(chain, s) ? '通过' : s.status === 'passed' ? '依据不足' : s.statusLabel}</Tag>
                  </button>
                </th>
                <td><DevReadingLink to={chainStepAuditURL(chain, s.key, batch)} fromLabel="采购试跑">核对原证</DevReadingLink></td>
              </tr>
            ))}
            </tbody>
          </table>
        </div>
        <article aria-live="polite">
          <NodeFlow row={selected} role={selected.responsibleRole} ports={[selected.fromLabel, selected.toLabel]} />
          <SceneVerification
            row={{ chainKey: chain, stepKey: selected.key }}
            from={current.label}
            batch={verified(chain, selected) ? batch : undefined}
            onOpenVerification={onOpenVerification}
          />
          <h3>本批实际结果</h3>
          <p>{selected.observed}</p>
          <h3>办理条件</h3>
          <p>{selected.preconditions[0]}</p>
          <div className="erp-receipt-check__boundary">
            {selected.level} · 隔离样本
            <p>正常收货、退回、补换和纠正分别按原单核对。编号用于定位，各分支可以来自不同单据。</p>
          </div>
        </article>
      </SplitLayout>
    </Flex>
  )
}
