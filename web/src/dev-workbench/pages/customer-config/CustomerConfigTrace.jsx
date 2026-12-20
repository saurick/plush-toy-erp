import { Typography } from 'antd'

const { Text } = Typography

const artifactLabels = Object.freeze({
  manifest: '发布 JSON',
  evidence: '发布 JSON · 仅评审',
  frontend: '前端部署配置',
  source: '不进入发布清单',
})

export function CustomerConfigTrace({ trace }) {
  return (
    <section className="erp-dev-customer-trace" aria-label="配置用途与去向">
      <dl>
        {trace.generated ? (
          <div>
            <dt>声明字段</dt>
            <dd>编译时生成</dd>
          </div>
        ) : null}
        <div>
          <dt>编译去向</dt>
          <dd>
            <Text strong>{artifactLabels[trace.kind]}</Text>
          </dd>
        </div>
        <div>
          <dt>谁读取</dt>
          <dd>{trace.use}</dd>
        </div>
      </dl>
    </section>
  )
}
