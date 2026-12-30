import React from 'react'
import { Tag } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../WorkbenchPattern.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { getQualityGateStatusMeta, selectDisplayedQualityGateOperation } from '../../config/devQualityGates.mjs'
import { shortCommit } from '../../config/qualityGatePresentation.mjs'

export function OperationStatusTag({ operation }) {
  const meta = getQualityGateStatusMeta(operation?.status || 'missing')
  if (operation?.displayContext === 'history') {
    return <Tag>历史 · {meta.label}</Tag>
  }
  return <Tag color={meta.tone}>{meta.label}</Tag>
}

export function ContextStrip({
  summary,
  status,
  summaryError,
  view,
  standalone = false,
  flat = false,
  environment,
  refreshing = false,
}) {
  const blocked = Boolean(summaryError || status?.tone === 'error' || (summary?.environment && !summary.environment.disposableDatabaseReady))
  const dirty = summary?.repository.dirty
  const recommendation = dirty && !summary?.currentOperation
    ? '按改动核对缺口。未提交部分不计入发布证明。'
    : status?.recommendation
  const nextStep = recommendation ? `下一步：${recommendation}` : null
  const evidence = !summaryError && (status?.description || status?.notProven?.length) ? (
    <>
      {status.description ? <div>{status.description}</div> : null}
      {status.notProven?.length ? <div>尚未证明：{status.notProven.join('、')}</div> : null}
    </>
  ) : null
  const notice = (
    <WorkbenchNotice
      className="erp-dev-quality-status-banner"
      tone={summaryError ? 'error' : status?.tone || 'loading'}
      title={summaryError ? '质量门禁状态读取失败' : status?.title || '正在读取当前质量状态'}
      description={summaryError
        ? `${summaryError} 请刷新状态；当前数据尚未重新核实。`
        : nextStep}
      details={evidence}
    />
  )
  if (view === 'checks') {
    const strict = selectDisplayedQualityGateOperation(summary, { profile: 'strict' })
    const failed = strict && strict.displayContext !== 'history' && strict.status === 'failed'
    const offline = summary?.environment && !summary.environment.disposableDatabaseReady
    const error = Boolean(summaryError || failed || status?.tone === 'error')
    const urgent = Boolean(error || offline || summary?.currentOperation)
    const title = summaryError ? '质量门禁状态读取失败'
      : refreshing ? '正在更新' : !summary ? '正在读取'
        : failed ? '当前严格门禁未通过' : offline ? '隔离环境未就绪'
          : dirty && !urgent ? '有未提交改动' : status.title
    return (
      <section className="erp-dev-quality-context erp-dev-quality-context--inline" aria-label="当前质量门禁上下文">
        <span data-environment={environment.kind} aria-label="执行与报告来源">{standalone ? '服务端工作区' : '本地工作区'}</span>
        <Tag role={error ? 'alert' : 'status'} color={error ? 'error' : offline ? 'warning' : refreshing ? 'processing' : status?.tone}>
          {title}
        </Tag>
        <SupplementalHelp
          toolbar
          label="工作区判断依据"
          aria-label="工作区判断依据"
          width={560}
          placement="bottomRight"
          popoverClassName="erp-dev-quality-context-help"
          content={(
            <>
              <strong>{environment.label}</strong>
              <p>{environment.detail}</p>
              {summary ? <WorkbenchFacts items={[
                { label: summaryError || refreshing ? '上次版本' : '版本', value: shortCommit(summary.repository.commit) },
                { label: '读取于', value: <DevTimestamp value={summary.generatedAt} /> },
              ]}
              /> : null}
              {notice}
            </>
          )}
        />
      </section>
    )
  }
  return (
    <WorkbenchSection flat={flat || view === 'run'} className="erp-dev-quality-context" aria-label="当前质量门禁上下文">
      {!flat || blocked ? notice : null}
      <div className="erp-dev-quality-context__identity">
        <WorkbenchFacts items={[
          { label: flat ? '工作区' : standalone ? '服务端工作区版本' : '本地工作区版本', value: shortCommit(summary?.repository?.commit) },
          { label: flat ? '改动' : standalone ? '服务端改动' : '本地改动', value: summary?.repository?.dirty === true ? '有未提交改动' : summary?.repository?.dirty === false ? '干净' : '未核实' },
          { label: flat ? '读取于' : '统计读取于', value: <DevTimestamp value={summary?.generatedAt} missing="统计时间未证明" /> },
        ]}
        />
        {flat && !blocked ? (
          <SupplementalHelp toolbar label="工作区判断依据" aria-label="工作区判断依据" width={620} content={notice} placement="bottomLeft" popoverClassName="erp-dev-quality-context-help" />
        ) : null}
      </div>
    </WorkbenchSection>
  )
}
