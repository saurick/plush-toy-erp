import { WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DEV_SYSTEM_ARCHITECTURE_EXTENSIONS } from '../../config/devSystemArchitecture.mjs'
import { ModelChart, sequenceGraph } from '../modeling/ModelChart.jsx'
import { ReviewTable } from '../model-review/ReviewParts.jsx'
import '../modeling/modelWorkspace.css'
import '../modeling/nodeArchive.css'
import '../model-review/review.css'

const architecture = new Map(
  DEV_SYSTEM_ARCHITECTURE_EXTENSIONS.nodes.map((n) => [n.id, n])
)
const agreements = [
  {
    key: 'partner',
    label: architecture.get('partner').label,
    owner: '合作方',
    contract: '合作方登录与已授权的订单查询',
    guard: architecture.get('partner').description,
    phase: '已有只读合同',
  },
  {
    key: 'adapter',
    label: '外部 QMS 质检回调',
    owner: '外部质检系统',
    contract: architecture.get('adapter').description,
    guard: architecture.get('executor').description,
    phase: '设计示例 · 未联调',
  },
  {
    key: 'sdk',
    label: '薄 SDK',
    owner: '第二个独立消费者',
    contract: '复用稳定的查询合同，统一错误分类、超时与请求追踪。',
    guard: '不封装绕过授权的操作，不自动重试写入。',
    phase: '按需提取',
  },
]
const forbidden = '禁止越过 L4 直写核心表'
const sdkGraph = sequenceGraph('sdk-boundary', '外部系统接入与 L4 写入边界', [
  { key: 'adapter', label: '外部系统', sub: '合作方与外部 QMS', tone: 'green' },
  { key: 'sdk', label: '薄 SDK / 适配器', sub: '可选封装 · 协议与编码映射', tone: 'purple' },
  { key: 'gateway', label: 'ERP 受控 API', sub: '身份鉴权、幂等与范围', tone: 'purple' },
  { key: 'usecase', label: 'L4 业务能力层', sub: '唯一写入口 · 权限与事务', tone: 'blue' },
  { key: 'ledgers', label: 'L5/L6 账本与存储', sub: '主数据 · 单据 · 协同 · 事实', tone: 'slate' },
], 196)
sdkGraph.notation = 'c4Container'
sdkGraph.labels = { main: '受控接入与写入', exception: forbidden }
sdkGraph.edges.push({
  key: 'forbidden',
  from: 'adapter',
  to: 'ledgers',
  kind: 'exception',
  label: forbidden,
  item: 'forbidden',
})
// 禁止线从两端节点的外侧绕行，横排走下方，竖排走右侧。
const { LR, TB } = sdkGraph.layouts
const [left, top, width, height] = LR.boxes[0]
const bottom = top + height
LR.height += 48
LR.paths.push(`M${left + width / 2} ${bottom}V${LR.height - 16}H${LR.boxes.at(-1)[0] + width / 2}V${bottom}`)
const [x, y, w, h] = TB.boxes[0]
TB.width += 48
TB.paths.push(`M${x + w} ${y + h / 2}H${TB.width - 16}V${TB.boxes.at(-1)[1] + h / 2}H${x + w}`)

architecture.set('sdk', {
  label: '薄 SDK / 适配器',
  description: '薄 SDK 仅在出现第二个独立消费者时按需提取，只封装稳定契约、超时与追踪，不内置业务规则、不自动重试写操作。适配器负责协议与编码映射，符合契约的调用方可直接访问受控 API。',
})

export default function CustomerExtensionBoundary({ view, selected: key, select }) {
  const node = architecture.get(key)
  return (
    <WorkbenchSection flat title="外部接入与 SDK">
      {view === 'graph' ? (
        <>
          <ModelChart graph={sdkGraph} kind="sdk" active={key} select={select} />
          <div className="erp-archive-note" aria-live="polite">
            {node ? (
              <>
                <strong>{node.label}</strong>
                {node.description}
              </>
            ) : (
              <strong>{forbidden}，回执须由领域服务校验。</strong>
            )}
          </div>
        </>
      ) : (
        <ReviewTable
          label="扩展与 SDK 边界"
          rows={agreements}
          columns={[['接入项', '18%'], ['对端系统', '14%'], ['适配与合同边界', '23%'], ['安全与一致性要求'], ['阶段', '14%']]}
          render={(r) => [r.label, r.owner, r.contract, r.guard, r.phase]}
        />
      )}
    </WorkbenchSection>
  )
}
