import { useReviewSettings } from '../model-review/useReviewSettings.mjs'
import { useReviewEvidence } from '../model-review/useReviewEvidence.mjs'
import { Result } from '../model-review/ReviewParts.jsx'
import { TextRow, Slice } from './ModelParts.jsx'

function Cases({ settings, reviewMode, nodeId, ruleIds }) {
  const { rows, errors, loading } = useReviewEvidence({ settings, reviewMode, revision: 0 })
  const cases = rows.filter((row) =>
    nodeId ? row.nodes.includes(nodeId) : row.ruleIDs?.some((id) => ruleIds?.includes(id))
  )
  return (
    <Slice title={`关联用例（${cases.length}）`}>
      {loading && <p role="status">正在核对本机验证记录…</p>}
      {errors.length > 0 && <p role="alert">{errors.join('、')}读取失败，相关结果待核实。</p>}
      {!loading && !cases.length && <p>当前动作没有单独关联的用例。</p>}
      {cases.map((row) => (
        <section className="erp-model-note" key={row.key}>
          <div className="erp-model-row">
            <strong>{row.label}</strong>
            <Result status={row.status} />
          </div>
          {row.reason && (
            <TextRow title="推演影响">
              {row.reason} 原始证据 <Result status={row.actual} />
            </TextRow>
          )}
          <TextRow title="核对预期">{row.expected}</TextRow>
          <TextRow title={row.scopeName}>{row.basis}</TextRow>
        </section>
      ))}
    </Slice>
  )
}

export default function ModelContext({ tab, nodeId, reviewMode, ruleIds }) {
  const { settings, overview } = useReviewSettings()
  if (overview.status !== 'ready') return <p role="alert">未能确认当前客户配置，无法核对影响范围。</p>
  if (tab === 'cases') return <Cases {...{ settings, reviewMode, nodeId, ruleIds }} />
  const matches = settings.filter((s) => s.nodes.includes(nodeId))
  return (
    <Slice title="当前动作的配置影响">
      {!matches.length && <p>当前动作未登记独立的配置项。</p>}
      {matches.map((item) => (
        <section key={item.key} className="erp-model-note">
          <strong>{item.label}</strong>
          <TextRow title={item.source}>
            {item.status}
            {item.mode === reviewMode ? ' · 当前推演' : ''}
          </TextRow>
          <TextRow title="适用范围">{item.description}</TextRow>
          <TextRow title="办理限制">{item.guard}</TextRow>
        </section>
      ))}
    </Slice>
  )
}
