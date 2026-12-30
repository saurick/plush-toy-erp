import React, { useState } from 'react'
import { Alert, Button, Input, Space, Typography } from 'antd'
import Pagination from '@/common/components/pagination/AppPagination'
import Select from '@/common/components/select/AppSelect'
import SearchInput from '@/common/components/SearchInput'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { saveFinanceMonthReview } from '../../api/operationalFactApi.mjs'
import { formatUnixDateTime } from '../../utils/masterDataOrderView.mjs'
import {
  monthReviewCounts,
  monthReviewReminder,
} from '../../utils/financeMonthReview.mjs'
import {
  isMutationResultUnknown,
  secureMutationUUID,
} from '../../utils/mutationAttempt.mjs'
import BusinessLink from '../business-list/BusinessLink.jsx'

const actions = {
  draft: '暂存差异',
  submit: '提交复核',
  approve: '复核通过',
  return: '退回待核',
}
const describe = (line) =>
  [line.title, line.account, line.amount, line.currency]
    .filter(Boolean)
    .join(' · ')
const emptyBank = () => ({
  key: '',
  date: '',
  resolution: '',
  ref: '',
  account: '',
  currency: '',
  amount: '',
})

function SourceEvidence({ lines, entries, onChange, locked }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const visible = lines.filter((line) => describe(line).includes(search.trim()))
  const size = 8
  return (
    <>
      <Space wrap>
        {lines.some((l) => l.kind === 'followup') && (
          <Alert
            type="info"
            message="更正须回原单办理，再回原月刷新并复核。这里可申请认可差异或延期，不能手动标记已更正。"
          />
        )}
        <Typography.Text strong>核对明细 · {visible.length} 项</Typography.Text>
        {lines.length > size && (
          <SearchInput
            allowClear
            placeholder="查单号或往来方"
            onSearch={(value) => {
              setSearch(value)
              setPage(1)
            }}
          />
        )}
      </Space>
      {visible.slice((page - 1) * size, page * size).map((line) => {
        const row = entries[line.key] || {
          key: line.key,
          amount: '',
          ref: '',
          resolution: '',
        }
        const field = (key, label) => (
          <Input
            aria-label={`${line.title} ${label}`}
            disabled={locked}
            placeholder={label}
            value={row[key]}
            maxLength={255}
            onChange={(event) =>
              onChange({ ...row, [key]: event.target.value })
            }
          />
        )
        return (
          <div key={line.key}>
            <Typography.Text type={line.kind === 'stop' ? 'danger' : undefined}>
              {describe(line)}
            </Typography.Text>
            {[
              'reference',
              'balance',
              'difference',
              'followup',
              'invoice',
            ].includes(line.kind) && (
              <Space.Compact block>
                {line.kind === 'balance' && field('amount', '对方确认余额')}
                {line.kind === 'invoice' && field('amount', '独立填写整票数值')}
                {['difference', 'followup'].includes(line.kind) && (
                  <Select
                    aria-label="差异处置"
                    disabled={locked}
                    value={row.decision || 'open'}
                    onChange={(decision) => onChange({ ...row, decision })}
                    options={[
                      { value: 'open', label: '待处理' },
                      { value: 'accepted', label: '申请认可差异' },
                      { value: 'defer', label: '转下月跟踪' },
                    ]}
                  />
                )}
                {field('ref', '凭据或回执编号')}
                {!['reference', 'invoice'].includes(line.kind) &&
                  field(
                    'resolution',
                    line.kind === 'difference'
                      ? '差异处理结论'
                      : '差异说明与处理'
                  )}
              </Space.Compact>
            )}
          </div>
        )
      })}
      {visible.length > size && (
        <Pagination
          size="small"
          current={page}
          pageSize={size}
          onChange={setPage}
          total={visible.length}
          showSizeChanger={false}
        />
      )}
    </>
  )
}

function StatementTotals({ rows, setRows, locked }) {
  const add = () =>
    setRows([
      ...rows,
      {
        account: '',
        currency: '',
        count: '',
        income: '',
        expense: '',
        ref: '',
      },
    ])
  return (
    <>
      <Typography.Text strong>银行对账单汇总</Typography.Text>
      <Typography.Text type="secondary">
        请逐账户、逐币种独立抄录对账单总数，零发生也须填写。收入、支出均填正数或零，计入本月实际到账的前期未达项。
      </Typography.Text>
      {rows.map((r, i) => (
        <Space.Compact block key={i}>
          {Object.entries({
            ref: '账单编号',
            account: '账单账户',
            currency: '账单币种',
            count: '账单笔数',
            income: '账单收入',
            expense: '账单支出',
          }).map(([k, label]) => (
            <Input
              key={k}
              disabled={locked}
              aria-label={label}
              placeholder={label}
              value={r[k]}
              maxLength={255}
              onChange={(e) =>
                setRows(
                  rows.map((v, j) =>
                    i === j ? { ...v, [k]: e.target.value } : v
                  )
                )
              }
            />
          ))}
          {!locked && (
            <Button onClick={() => setRows(rows.filter((_, j) => i !== j))}>
              移此账户
            </Button>
          )}
        </Space.Compact>
      ))}
      {!locked && <Button onClick={add}>添加对账单</Button>}
    </>
  )
}

function StatementRows({ lines, bank, setBank, locked }) {
  const options = lines
    .filter((r) => ['payment', 'later'].includes(r.kind))
    .map((r) => ({ value: r.key, label: describe(r) }))
  const [page, setPage] = useState(1)
  const size = 6
  function update(i, key, value) {
    setBank(bank.map((b, j) => (i === j ? { ...b, [key]: value } : b)))
  }
  return (
    <>
      <Typography.Text strong>
        对账单流水 · {bank.length} 笔，可匹配收付及冲销 {options.length}{' '}
        笔（含后月）
      </Typography.Text>
      <Typography.Text type="secondary">
        按对账单逐笔录入。只写账户摘要，收款为正、付款为负，冲销反向。未达项先暂存，银行先发生时在流水月选后月入账单据，ERP
        先发生时在入账月选实际流水日期。跨月请填写依据。
      </Typography.Text>
      {bank.slice((page - 1) * size, page * size).map((b, index) => {
        const i = (page - 1) * size + index
        return (
          <div key={i}>
            <Space.Compact block>
              {Object.entries({
                date: '流水日期 YYYY-MM-DD',
                account: '账户摘要',
                ref: '流水号',
                currency: '币种',
                amount: '带符号金额',
                resolution: '跨月到账依据',
              }).map(([k, label]) => (
                <Input
                  key={k}
                  disabled={locked}
                  aria-label={label}
                  placeholder={label}
                  value={b[k] || ''}
                  maxLength={255}
                  onChange={(e) => update(i, k, e.target.value)}
                />
              ))}
            </Space.Compact>
            <Space.Compact block>
              <Select
                showSearch
                optionFilterProp="label"
                disabled={locked}
                aria-label="匹配收付款"
                placeholder="选择对应收付款或冲销"
                value={
                  options.some((o) => o.value === b.key) ? b.key : undefined
                }
                options={options}
                style={{ width: '100%' }}
                onChange={(value) => update(i, 'key', value)}
              />
              {!locked && (
                <Button
                  onClick={() => {
                    setBank(bank.filter((_, j) => i !== j))
                    setPage(
                      Math.max(
                        1,
                        Math.min(page, Math.ceil((bank.length - 1) / size))
                      )
                    )
                  }}
                >
                  移除此行
                </Button>
              )}
            </Space.Compact>
          </div>
        )
      })}
      {bank.length > size && (
        <Pagination
          current={page}
          pageSize={size}
          total={bank.length}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
      {!locked && (
        <Button
          onClick={() => {
            setBank([...bank, emptyBank()])
            setPage(Math.ceil((bank.length + 1) / size))
          }}
        >
          添加流水
        </Button>
      )}
    </>
  )
}

export default function FinanceMonthReview({ entry, onSaved }) {
  const { review, reload, writable } = entry
  if (!review) {
    return (
      <Alert
        type="info"
        message={entry.summary}
        action={
          !entry.loading && reload && <Button onClick={reload}>重新读取</Button>
        }
      />
    )
  }
  return (
    <ReviewForm
      review={review}
      writable={writable}
      reload={reload}
      onSaved={onSaved}
    />
  )
}

function ReviewForm({ review, writable, reload, onSaved }) {
  const [version, setVersion] = useState(null)
  const older = review.history.find((row) => row.revision === version)
  const current = review.history[0]
  const evidence = older ? older.evidence : current?.evidence
  const original = review.changed ? null : current?.evidence?.input
  const [entries, setEntries] = useState(() =>
    Object.fromEntries((original?.entries || []).map((e) => [e.key, e]))
  )
  const [statements, setStatements] = useState(() => original?.statements || [])
  const [bank, setBank] = useState(() => original?.bank || [])
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const readOnly = review.submitted || review.confirmed
  const locked = !!older || readOnly || !writable || saving || !!pending
  const cash = review.item === 'cash'
  const label = review.confirmed
    ? '重新核对原因'
    : review.submitted
      ? '复核意见或退回原因'
      : cash
        ? '对账与交接依据'
        : '核对说明'
  const send = async (action) => {
    if (saving) return
    setSaving(true)
    setError('')
    let request = pending
    try {
      request ??= {
        period: review.period,
        item: review.item,
        expected_revision: review.revision,
        basis: review.basis,
        action,
        note: note.trim(),
        input: readOnly
          ? {}
          : { entries: Object.values(entries), bank, statements },
        idempotency_key: secureMutationUUID(),
      }
      await saveFinanceMonthReview(request)
      onSaved()
    } catch (err) {
      const unknown = isMutationResultUnknown(err)
      setPending(unknown ? request : null)
      setError(
        unknown
          ? '结果尚未确认，请重新读取或重试原提交。'
          : getActionErrorMessage(err, actions[action])
      )
    } finally {
      setSaving(false)
    }
  }
  const submit = () => send('submit')
  const draft = () => send('draft')
  const approve = () => send('approve')
  const reopen = () => send('return')
  const retry = () => send(pending.action)
  const disabled = !note.trim() || saving
  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Text strong>{monthReviewReminder(review)}</Typography.Text>
      {['cash', 'settlement'].includes(review.item) && (
        <Typography.Text>
          {monthReviewCounts(review.item, review.counts)}
        </Typography.Text>
      )}
      {review.open_periods.map((period) => (
        <BusinessLink
          key={period}
          to={`/erp/finance/month-end-check?month=${period}`}
        >
          查看 {period} 未完事项
        </BusinessLink>
      ))}
      {review.history.length > 0 && (
        <Space wrap>
          <Typography.Text strong>办理记录</Typography.Text>
          <Button
            type={!older ? 'primary' : 'default'}
            onClick={() => setVersion(null)}
          >
            当前依据
          </Button>
          {review.history.map((r) => (
            <Button
              key={r.revision}
              type={version === r.revision ? 'primary' : 'default'}
              onClick={() => setVersion(r.revision)}
            >
              第 {r.revision} 版 · {actions[r.evidence?.action] || '历史记录'}
            </Button>
          ))}
        </Space>
      )}
      {(older || current) && (
        <div>
          {(older || current).actor} ·{' '}
          {formatUnixDateTime(Date.parse((older || current).saved_at) / 1000)} ·{' '}
          {(older || current).note}
        </div>
      )}
      {review.changed && !older && (
        <Alert
          type="warning"
          message="业务依据已变化，请对照旧版重新填写。本次不沿用旧结论。"
        />
      )}
      {(older || !review.changed) && evidence?.problems?.length > 0 && (
        <Alert
          type="warning"
          message={`已记录 ${evidence.problems.length} 项差异`}
          description={evidence.problems.join('；')}
        />
      )}
      {older && !evidence && (
        <Alert
          type="info"
          message="此历史版本未保存逐项依据，仅能查阅原办理说明。"
        />
      )}
      {cash && (!older || evidence) && (
        <StatementTotals
          rows={older ? evidence.input?.statements || [] : statements}
          setRows={setStatements}
          locked={locked}
        />
      )}
      <SourceEvidence
        key={`sources-${version || 'live'}`}
        lines={older ? evidence?.lines || [] : review.lines}
        entries={
          older
            ? Object.fromEntries(
                (older.evidence?.input?.entries || []).map((r) => [r.key, r])
              )
            : entries
        }
        locked={locked}
        onChange={(row) => setEntries({ ...entries, [row.key]: row })}
      />
      {cash && (!older || evidence) && (
        <StatementRows
          key={`bank-${version || 'live'}`}
          lines={
            older
              ? older.evidence?.lines || []
              : [...review.lines, ...(review.later_payments || [])]
          }
          locked={locked}
          bank={older ? older.evidence?.input?.bank || [] : bank}
          setBank={setBank}
        />
      )}
      {!older && writable && (
        <>
          <label>
            {label}（必填）
            <Input.TextArea
              aria-label={label}
              rows={2}
              maxLength={255}
              value={note}
              disabled={saving || !!pending}
              onChange={(e) => setNote(e.target.value)}
              placeholder="说明核对结论、差异处置或退回原因，勿填写完整账号"
            />
          </label>
          <Typography.Text type="secondary">
            差异可暂存。提交后由另一名有权限的人员复核，不会触发实际收付或正式关账。
          </Typography.Text>
          <Space wrap>
            {pending ? (
              <Button loading={saving} onClick={retry}>
                重试原提交
              </Button>
            ) : readOnly ? (
              <>
                {review.can_approve && (
                  <Button type="primary" disabled={disabled} onClick={approve}>
                    复核通过
                  </Button>
                )}
                <Button disabled={disabled} onClick={reopen}>
                  退回待核
                </Button>
              </>
            ) : (
              <>
                <Button disabled={disabled} onClick={draft}>
                  暂存差异
                </Button>
                <Button
                  type="primary"
                  disabled={disabled || !review.can_confirm}
                  onClick={submit}
                >
                  提交复核
                </Button>
              </>
            )}
            {error && (
              <Button disabled={saving} onClick={reload}>
                重新读取
              </Button>
            )}
          </Space>
          {error && <Alert type="error" message={error} />}
        </>
      )}
      {!writable && (
        <Typography.Text type="secondary">
          当前仅可查阅，请交责任岗位办理。
        </Typography.Text>
      )}
    </Space>
  )
}
