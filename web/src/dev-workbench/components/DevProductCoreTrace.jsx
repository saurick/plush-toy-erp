import { useEffect, useState } from 'react'
import { Tag, Typography } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { PRODUCT_CHANGE_TRACE_API } from '../config/devProductCoreChangeRecords.mjs'
import { DEV_DELIVERY_TARGETS, DEV_VERSION_CENTER_ROUTE } from '../config/devDelivery.mjs'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'
import DevTimestamp from './DevTimestamp.jsx'

const { Text } = Typography
const short = (sha) => sha.slice(0, 10)
const targetName = (key) => DEV_DELIVERY_TARGETS.find((entry) => entry.key === key)?.shortLabel || '未识别环境'

export function ChangeEvidence({ event }) {
  return event.type === 'verified' ? (
    <span>
      第 {event.version} 版 · {event.label} · {event.tests} 项{event.passed ? '通过' : '未全部通过'} ·{' '}
      {event.dirty ? '工作区快照' : '提交'} {short(event.dirty ? event.fingerprint : event.sha)}
    </span>
  ) : (
    <span>
      第 {event.version} 版 · {targetName(event.target)} · {event.release} · {event.role} ·{' '}
      {event.result === 'passed' ? '验收通过' : '验收未通过'} · {event.reference}
    </span>
  )
}

function Stage({ label, status, tone, children }) {
  return (
    <li>
      <div>
        <strong>{label}</strong> <Tag color={tone}>{status}</Tag>
      </div>
      <div>{children}</div>
    </li>
  )
}

function Records({ items }) {
  return items.map((event) => (
    <div key={event.at}>
      <ChangeEvidence event={event} /> <DevTimestamp value={event.at} />
    </div>
  ))
}

function DeliveryStage({ group, waiting }) {
  const found = group?.items.length
  const status = !group
    ? waiting
    : group.status === 'unavailable'
      ? '暂不可读'
      : group.status === 'partial'
        ? '部分待核对'
        : found
          ? `${found} 条记录`
          : '未找到匹配记录'
  return (
    <Stage label="环境部署" status={status} tone={found ? 'blue' : undefined}>
      {group?.items.map((item) => (
        <div key={item.id || item.sha}>
          {targetName(item.target)} · {item.action === 'rollback' ? '回滚至' : '部署'}{' '}
          <strong>{item.version}</strong> · {item.exact ? '同一提交' : '历史包含该提交'} · {short(item.sha)}{' '}
          <DevTimestamp value={item.at} />
        </div>
      ))}
      {group && (
        <Text type="secondary">
          查最近 50 条本地已核对的部署和回滚回执，当前运行版本另查环境。
        </Text>
      )}
    </Stage>
  )
}

function DecisionTrace({ record, decision, sha, onSelect, versions, captureSourceContext }) {
  const version = decision.decisionVersion
  const [refresh, setRefresh] = useState(0)
  const [state, setState] = useState(null)
  const { id } = record
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ id, version })
    if (sha) params.set('sha', sha)
    requestWorkbenchJson(fetch, `${PRODUCT_CHANGE_TRACE_API}?${params}`, { signal: controller.signal, method: 'GET' })
      .then((data) => {
        if (
          data.id !== id ||
          data.version !== version ||
          !Array.isArray(data.commits) ||
          (sha && data.git === 'read' && data.sha !== sha) ||
          (data.sha && !data.commits.some((item) => item.sha === data.sha))
        ) {
          throw new Error('trace')
        }
        if (!controller.signal.aborted) setState({ data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ failed: true })
      })
    return () => controller.abort()
  }, [id, version, sha, refresh])
  const data = state?.data
  const current = data?.commits.find((item) => item.sha === data.sha)
  const events = record.events.filter((item) => item.version === version).reverse()
  const checks = events.filter((item) => item.type === 'verified')
  const acceptance = events.filter((item) => item.type === 'acceptance' && item.implementation === current?.sha)
  const waiting = !state ? '读取中' : !data || data.git === 'unavailable' ? '暂不可读' : '待关联提交'
  const historyUrl = current && `${DEV_VERSION_CENTER_ROUTE}?view=history&history_q=${current.sha}`
  return (
    <>
      <div className="erp-dev-product-changes-version-tools">
        <AppSelect
          aria-label="追踪决定版本"
          value={version}
          options={versions.map((entry) => ({
            value: entry.decisionVersion,
            label: `第 ${entry.decisionVersion} 版`,
          }))}
          onChange={(value) => onSelect({ version: value })}
        />
        <ToolbarButton
          loading={!state}
          onClick={() => {
            setState(null)
            setRefresh(refresh + 1)
          }}
        >
          刷新交付证据
        </ToolbarButton>
        {sha && (
          <ToolbarButton onClick={() => onSelect({ version })}>
            回到最近提交
          </ToolbarButton>
        )}
      </div>
      {record.status !== 'confirmed' && <Text type="secondary">以下为历史决定，当前事项尚未确认或已关闭。</Text>}
      {state?.failed && <div role="alert">交付证据读取失败，请刷新重试或回到最近提交。</div>}
      <ol aria-label="决定与交付证据" className="erp-dev-product-trace">
        <Stage label="决定" status={`第 ${version} 版`} tone="blue">
          {decision.decision.rule} <DevTimestamp value={decision.at} action="确认" />
          <div>验收条件 · {decision.decision.acceptance}</div>
        </Stage>
        <Stage
          label="本地验证"
          status={checks.length ? (checks[0].passed ? '最近通过' : '最近未通过') : '未记录'}
          tone={checks.length ? (checks[0].passed ? 'success' : 'error') : undefined}
        >
          <Records items={checks} />
          {checks.length > 0 && <Text type="secondary">仅证明当次验证范围。下方提交另按 Git 历史核对。</Text>}
        </Stage>
        <Stage label="代码提交" status={current ? `${data.commits.length} 次关联` : waiting}>
          {current ? (
            <>
              <AppSelect
                aria-label="核对实现提交"
                value={data.sha}
                options={data.commits.map((item) => ({ value: item.sha, label: short(item.sha) }))}
                onChange={(value) => onSelect({ version, sha: value })}
              />{' '}
              <DevTimestamp value={current.at} />
              <div>
                <Text copyable>{current.sha}</Text>
              </div>
            </>
          ) : (
            '按决定标识查当前 Git 历史，关联不证明已实现全部要求。'
          )}
        </Stage>
        <DeliveryStage group={data?.deployments} waiting={waiting} />
        <Stage label="验收反馈" status={acceptance.length ? '有记录' : current ? '未登记' : waiting}>
          {acceptance.length ? (
            <Records items={acceptance} />
          ) : (
            '须有对应版本、环境和明确反馈。发布或测试通过不能代替验收。'
          )}
        </Stage>
      </ol>
      {current && (
        <DevReadingLink
          buttonType="default"
          to={historyUrl}
          fromLabel="交付追踪"
          directoryDestination={(url) => url === historyUrl}
          captureSourceContext={captureSourceContext}
        >
          查该提交的操作记录
        </DevReadingLink>
      )}
    </>
  )
}

export default function DevProductCoreTrace({ record, versions, selected, onSelect, captureSourceContext }) {
  const decision = versions.find((entry) => entry.decisionVersion === selected?.version) || versions[0]
  if (!decision) return <Text type="secondary">尚无确认决定。确认后按决定版本追踪提交与交付。</Text>
  const version = decision.decisionVersion
  const sha = selected?.version === version ? selected.sha : ''
  return (
    <div className="erp-dev-product-change-trace">
      <DecisionTrace
        key={`${record.id}-${record.events.length}-${version}-${sha}`}
        record={record}
        versions={versions}
        captureSourceContext={captureSourceContext}
        decision={decision}
        sha={sha}
        onSelect={onSelect}
      />
    </div>
  )
}
