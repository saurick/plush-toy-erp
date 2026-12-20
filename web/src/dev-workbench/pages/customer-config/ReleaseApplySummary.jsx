import DevTimestamp from '../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'

export function ReleaseApplySummary({ releaseState, releaseBatch }) {
  if (releaseState.status !== 'historical') return null
  const { operation, result } = releaseState
  const blocked = operation.status === 'blocked' || result?.status === 'blocked'
  const failed = operation.status === 'failed'
  const status = blocked ? '当时受阻' : failed ? '当时失败' :
    operation.status === 'passed' && result?.status === 'ready' ? '当时通过' : '结果未证明'
  return (
    <div className="erp-dev-customer-release-result">
      <WorkbenchNotice
        tone={failed ? 'error' : 'warning'}
        title={`历史检查 · ${status}`}
        description="仅对应所选目标和批次，当前工作区及实际生效状态需单独核对。"
      />
      <WorkbenchFacts items={[
        { label: '批次', value: releaseBatch },
        { label: '配置版本', value: result?.summary?.revision || '未证明' },
        { label: '记录时间', value: <DevTimestamp value={result?.generatedAt || operation.finishedAt} missing="未证明" /> },
      ]}
      />
      {result?.missing?.length ? <ul>{result.missing.map((item) => <li key={item}>{item}</li>)}</ul> : null}
      <details>
        <summary>历史配置范围</summary>
        <WorkbenchFacts items={[
          { label: '页面投影', value: result?.summary?.pageCount ?? '未证明' },
          { label: '模块状态', value: result?.summary?.moduleStateCount ?? '未证明' },
        ]}
        />
      </details>
    </div>
  )
}
