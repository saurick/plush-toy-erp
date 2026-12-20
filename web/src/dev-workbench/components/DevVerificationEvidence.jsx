import { Button, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import AppSelect from '@/common/components/select/AppSelect.jsx'

import DevTestingDetails from './DevTestingDetails.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import { DEV_INFRASTRUCTURE_ROUTE } from '../config/devRoutes.mjs'
import DevDeploymentTopology from './DevDeploymentTopology.jsx'
import { useDevVerificationEvidence } from '../hooks/useDevVerificationEvidence.mjs'
import {
  DEV_DELIVERY_TARGETS,
  deliveryStatusPresentation,
} from '../config/devDelivery.mjs'
import '../styles/dev-verification-evidence.css'

const CHECK_LABELS = {
  tests: '运行冒烟',
  migration: '迁移',
  recovery: '备份恢复',
  deployment: '部署读回',
}
const RECEIPT_CHECK_LABELS = {
  releaseIdentity: '制品身份',
  health: '健康检查',
  ready: '就绪检查',
  basicSmoke: '业务基础冒烟',
  publicEntry: '公网入口',
  backupRestore: '新备份与隔离恢复',
  staticConfig: '静态配置',
  dataEnvironment: '数据环境',
}

function ReceiptDetails({ target }) {
  const { operation } = target
  return (
    <div
      className="erp-dev-verification-evidence__details"
      id={`verification-receipt-${target.key}`}
    >
      {operation ? (
        <>
          <p>
            操作：<code>{operation.id}</code> · {operation.version} ·{' '}
            {deliveryStatusPresentation(operation.status).label}
          </p>
          <DevTimestamp
            value={operation.evidence?.finishedAt || operation.updatedAt}
            action="执行完成于"
          />
          <p>
            回执 SHA-256：
            <code>{operation.evidence?.receiptSha256 || '未读回'}</code>
          </p>
          <p>
            迁移要求：{operation.evidence?.migration?.required || '未证明'}
            ；实际读回：{operation.evidence?.migration?.readback || '未证明'}
          </p>
          <p>
            备份：{operation.evidence?.backup?.alias || '未读回'}；恢复核验：
            {operation.evidence?.backup?.restoreChecked === true
              ? '通过'
              : '未证明'}
          </p>
          <p>
            备份 SHA-256：
            <code>{operation.evidence?.backup?.sha256 || '未读回'}</code>
          </p>
          <ul>
            {Object.entries(operation.evidence?.checks || {}).map(
              ([key, passed]) => (
                <li key={key}>
                  {RECEIPT_CHECK_LABELS[key] || key}：
                  {passed === true ? '通过' : '未通过'}
                </li>
              )
            )}
          </ul>
          <ol>
            {operation.stages.map((stage) => (
              <li key={stage.id}>
                {stage.label}：{deliveryStatusPresentation(stage.status).label}{' '}
                ·{' '}
                {stage.durationMs === null
                  ? '耗时未证明'
                  : `${stage.durationMs} ms`}
              </li>
            ))}
          </ol>
          {operation.gitlabRecord?.evidenceUrl ? (
            <a
              href={operation.gitlabRecord.evidenceUrl}
              target="_blank"
              rel="noreferrer"
            >
              GitLab 原始交付证据
            </a>
          ) : null}
        </>
      ) : (
        <p>
          没有取得与运行版本对应的完整执行回执，不能以健康检查或 CI 结果代替。
        </p>
      )}
    </div>
  )
}

function TargetStatus({ target, loading, failed }) {
  return <Tag color={loading ? undefined : failed ? 'error' : target.passed ? 'success' : 'warning'}>{loading ? '核对中' : failed ? '读取失败' : target.passed ? '通过' : '未证明'}</Tag>
}

function TargetRow({ target, loading, failed }) {
  const initial = !target.runtimeSha && loading
  const verified = Object.keys(CHECK_LABELS).filter((key) => target.verification?.[key]).length
  return (
    <tr>
      <th scope="row">{target.shortLabel}</th>
      <td>
        <code>{target.runtimeSha?.slice(0, 12) || '未读取'}</code>
        <div className="erp-dev-verification-evidence__version-note">
          {initial
            ? '等待读取运行版本'
            : !target.runtimeSha
              ? '运行版本未读回'
            : loading || failed
              ? '上次读取版本 · 本次待核对'
              : target.current
                ? '与当前工作区版本一致'
                : target.passed
                  ? '已验证运行版本 · 与当前工作区版本不同'
                  : '运行版本待核实'}
        </div>
      </td>
      <td>
        <TargetStatus target={target} loading={loading} failed={failed} />
        {!loading && !failed && verified ? (
          <div className="erp-dev-verification-evidence__version-note">{verified} / {Object.keys(CHECK_LABELS).length} 项已证明</div>
        ) : null}
      </td>
      <td>
        {initial ? '—' : (
          <DevTestingDetails
            id={`verification-receipt-${target.key}`}
            label={target.operation ? '查看回执' : '查看缺口'}
            title={`${target.shortLabel} · ${target.operation ? '执行回执' : '证据缺口'}`}
          >
            {loading || failed ? <p role="status">本次状态待核对，旧回执仅供追溯。</p> : null}
            <dl className="erp-dev-verification-evidence__checks">
              {Object.entries(CHECK_LABELS).map(([key, label]) => {
                const passed = !loading && !failed && target.verification?.[key]
                return (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd><Tag color={passed ? 'success' : 'warning'}>{passed ? '通过' : '未证明'}</Tag></dd>
                  </div>
                )
              })}
            </dl>
            <ReceiptDetails target={target} />
          </DevTestingDetails>
        )}
      </td>
    </tr>
  )
}

export default function DevVerificationEvidence({ targetsOnly = false, navigation }) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { state, loading, failed, refresh: reload } = useDevVerificationEvidence()
  const targets = (state?.targets || DEV_DELIVERY_TARGETS).map((target) => ({
    target,
    loading: loading && (!state || state.pending?.targets.includes(target.key)),
    failed: failed || state?.failed?.targets.includes(target.key),
  }))
  const topology = targets.find(({ target }) => target.key === params.get('target')) || targets[0]
  const selectTopology = (key) => {
    const next = new URLSearchParams(params)
    if (key) next.set('target', key)
    else next.delete('target')
    setParams(next, { state: location.state, preventScrollReset: true })
  }
  const refresh = <Button icon={<ReloadOutlined aria-hidden="true" />} loading={loading} onClick={reload}>重新核对服务器</Button>
  const readTime = <DevTimestamp value={state?.readAt} action="读取于" missing="尚未取得读取时间" />
  const details = (
    <WorkbenchSection flat title={targetsOnly ? '目标环境证据' : undefined}>
      <div className="erp-dev-tool-table-wrap">
        <table className="erp-dev-tool-table erp-dev-verification-evidence__table" data-table-lines="appearance" aria-label="目标服务器验证结果">
          <thead><tr><th scope="col">来源</th><th scope="col">版本</th><th scope="col">结果</th><th scope="col">详情</th></tr></thead>
          <tbody>
            {targets.map((props) => <TargetRow key={props.target.key} {...props} />)}
          </tbody>
        </table>
      </div>
    </WorkbenchSection>
  )
  return (
    <WorkbenchSection
      separate={targetsOnly}
      description={targetsOnly && readTime}
      className="erp-dev-verification-evidence"
      title={targetsOnly ? '环境读回' : '服务器测试与交付证据'}
      aria-label="服务器测试与交付证据"
      aria-busy={loading}
      tools={targetsOnly ? (
        <>
          {navigation}
          <Link className="erp-dev-reading-link" to={DEV_INFRASTRUCTURE_ROUTE}>查看网络架构与故障推演</Link>
          {refresh}
        </>
      ) : refresh}
    >
      {!targetsOnly && <p className="erp-dev-verification-evidence__source">{readTime}</p>}
      {failed ? (
        <WorkbenchNotice
          tone="error"
          title={
            state
              ? '服务器证据读取失败；上次记录仅供追溯，请重新核对。'
              : '服务器证据读取失败，请重新核对。'
          }
        />
      ) : null}
      {!failed && state?.errors?.length ? (
        <WorkbenchNotice
          tone="error"
          title={
            <div>
              {state.errors.map((error) => (
                <div key={error}>{error}</div>
              ))}
            </div>
          }
        />
      ) : null}
      {details}
      {targetsOnly ? (
        <DevDeploymentTopology
          target={topology.target}
          runtime={topology.target.runtime}
          publicEntry={topology.target.publicEntry}
          verification={topology.target.verification}
          operation={topology.target.operation}
          stale={Boolean(topology.target.runtimeSha && (topology.loading || topology.failed))}
          tools={(
            <AppSelect
              label="查看目标环境"
              aria-label="查看目标环境"
              value={topology.target.key}
              options={targets.map(({ target }) => ({ value: target.key, label: target.shortLabel }))}
              onChange={selectTopology}
            />
          )}
        />
      ) : null}
    </WorkbenchSection>
  )
}
