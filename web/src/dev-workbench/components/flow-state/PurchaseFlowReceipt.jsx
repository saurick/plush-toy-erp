import React, { useEffect, useId, useState } from 'react'
import { Button, Flex, Space, Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { readChainAuditReport, readChainVerificationBatches } from '../../config/devBusinessChainVerification.mjs'
import { describeChainAuditRun } from '../../config/devTestingOverview.mjs'
import { chainAuditStepKeysWithEvidence } from '../../config/devBusinessChainAudit.mjs'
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
export default function PurchaseFlowReceipt({ chainKey, onChangeChain }) {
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
  const run = describeChainAuditRun(data)
  const checked = chainAuditStepKeysWithEvidence(report, files)
  const verified = (key, step) => step.status === 'passed' && checked[key]?.includes(step.key)
  const current = report.chains.find((c) => c.key === chain)
  const selected = current.steps.find((step) => step.key === focus) || current.steps[0]
  const evidence = Array.isArray(selected.evidence) ? selected.evidence : []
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
        <span>隔离样本 · {batch}</span>
        <span>{run.scope}</span>
      </Flex>
      <Space wrap>
        {report.chains.filter((c) => purchaseScenes.includes(c.key)).map((c) => (
          <Button key={c.key} aria-pressed={chain === c.key} type={chain === c.key ? 'primary' : 'default'} onClick={() => { setChain(c.key); onChangeChain?.(c.key); setFocus('') }}>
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
          <AppReadTable aria-label="本批登记步骤">
            <tbody>{current.steps.map((s, i) => (
              <tr key={s.key} data-active={s === selected} {...recordRowAction(() => setFocus(s.key), { popup: false })}>
                <th scope="row">
                  <div>
                    <small>{String(i + 1).padStart(2, '0')}</small>
                    <strong>
                      {current.steps.some((other) => other.key !== s.key && other.label === s.label) && `${s.fromLabel} · `}
                      {s.label}
                    </strong>
                    <Tag color={verified(chain, s) ? 'green' : 'orange'}>{verified(chain, s) ? '本批通过' : s.status === 'passed' ? '依据不足' : s.statusLabel}</Tag>
                  </div>
                </th>
              </tr>
            ))}
            </tbody>
          </AppReadTable>
        </div>
        <article aria-live="polite">
          <NodeFlow row={selected} role={selected.responsibleRole} ports={[selected.fromLabel, selected.toLabel]} />
          <h3>本批实际结果</h3>
          <p>{selected.observed}</p>
          <h3>办理条件</h3>
          {selected.preconditions.map((line, i) => <p key={i}>{line}</p>)}
          {[['办理动作', selected.actions], ['预期结果', selected.results], ['核对事实', selected.facts]].map(([label, lines]) => (
            lines.length > 0 && (
              <section key={label}>
                <h3>{label}</h3>
                {lines.map((line, i) => <p key={i}>{line}</p>)}
              </section>
            )
          ))}
          <h3>本批验证依据</h3>
          <p>受测版本 · <code>{report.scope.sourceCommit}</code></p>
          <p>{run.environment} · {report.scope.data}</p>
          {report.coverageLimits.map((note) => <p key={note}>{note}</p>)}
          {report.scope.notIncluded.length > 0 && <p>未覆盖 · {report.scope.notIncluded.join('、')}</p>}
          {evidence.length ? evidence.map((item, i) => (
            <p key={i}>
              {item?.label || '验证附件'} · {files.some((entry) => entry.path === item?.path) ? '已归档' : '未找到归档文件'}
              {item?.path && <code>{item.path}</code>}
            </p>
          )) : <p>本步骤没有可核对的证据文件。</p>}
          <div className="erp-receipt-check__boundary">
            {selected.level} · 隔离样本
            <p>正常收货、退回、补换和纠正分别按原单核对。编号用于定位，各分支可以来自不同单据。</p>
          </div>
        </article>
      </SplitLayout>
    </Flex>
  )
}
