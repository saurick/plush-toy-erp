import { useState } from 'react'
import { Alert, Space, Tag, Typography } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { DevRouteAction } from '../../../components/DevReadingNavigation.jsx'
import DiagramNotationHelp from '@/common/components/diagram/DiagramNotationHelp.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { buildDevCustomerScopedRoute, resolveDevCustomerScope } from '../../../config/devCustomerScope.mjs'
import { workbenchTarget } from '../../../config/devWorkspaceTools.mjs'
import { DEV_DATABASE_MIGRATION_ROUTE, DEV_DRILL_RECOVERY_ROUTE, DEV_DELIVERY_ROUTE, DEV_VERSION_CENTER_ROUTE } from '../../../config/devRoutes.mjs'
import {
  DEV_DELIVERY_TARGETS,
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION,
  DEV_VERSION_CENTER_HISTORY_RESULT_PASSED,
  deliveryStatusPresentation,
} from '../../../config/devDelivery.mjs'

const { Paragraph, Text, Title } = Typography

export const OPERATION_POLL_INTERVAL_MS = 1500

export const OPERATION_DETAIL_FOCUS_RESTORE_FALLBACK_MS = 600

export const POLLING_OPERATION_STATUSES = new Set([
  'queued',
  'running',
  'launching',
  'waiting',
])

export const OPEN_OPERATION_STATUSES = new Set([
  ...POLLING_OPERATION_STATUSES,
  'ready',
])

export const OPERATION_HISTORY_RESULT_OPTIONS = [
  { label: '全部', value: DEV_VERSION_CENTER_HISTORY_FILTER_ALL },
  { label: '需处理', value: DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION },
  { label: '已通过', value: DEV_VERSION_CENTER_HISTORY_RESULT_PASSED },
]

export const OPERATION_HISTORY_ACTION_OPTIONS = [
  { label: '发布制品', value: 'release' },
  { label: '部署版本', value: 'promote' },
  { label: '回滚版本', value: 'rollback' },
  { label: '清空并重建数据', value: 'rebuild-database' },
]

export const OPERATION_HISTORY_TARGET_OPTIONS = [
  ...DEV_DELIVERY_TARGETS.map((target) => ({
    label: target.shortLabel,
    value: target.key,
  })),
  { label: '共享制品 · GitLab', value: 'gitlab-release' },
  { label: '历史制品 · GitHub', value: 'github-release' },
  { label: '历史目标 test-133', value: 'test-133' },
]

export const GIT_INDEX_LOCK_RECOVERY_FLOW = `flowchart LR
  B{"准备暂存或提交：index.lock 是否存在"}
  B -->|否| C["按精确文件或 hunk 写入 index<br/>启用 PID 旁车"]
  B -->|是| D["只读检查 HEAD、当前 index、锁与 PID 旁车"]
  D --> E{"有活动 owner、仓库 Git 进程<br/>或打开句柄吗"}
  E activeOwner@-.->|"有"| F(["保留现场<br/>只停止 Git 动作"])
  E -->|没有| G{"现场复核稳定<br/>当前 index 可解析吗"}
  G invalidIndex@-.->|"否"| F
  G -->|是| H["识别候选：空、相同、不同或损坏"]
  H --> I["备份当前 index<br/>同盘隔离锁与 PID 旁车<br/>写入恢复回执"]
  I --> J{"HEAD 与当前 index<br/>读回未变吗"}
  J changedIndex@-.->|"否"| F
  J -->|是| K{"候选不同或损坏吗"}
  K -->|是| L["复核隔离候选<br/>与本任务精确暂存范围"]
  K -->|否| C
  L --> C
  C --> M["继续原授权的暂存、提交与推送"]
  class F diagramBranchTerminal
  class activeOwner,invalidIndex,changedIndex diagramWarningWire`

export const AUTOMATION_EXECUTION_HANDOFF_FLOW = `flowchart LR
  A["等待其他项目会话结束"] --> B["心跳每 10 分钟只读重查会话与后台 writer"]
  B --> C{"全部结束且写入已停止？"}
  C -->|否| B
  C -->|是| D["先删除本次等待心跳"]
  D --> E{"删除结果已读回为 deleted？"}
  E blocked@-.->|"否"| F(["停止执行阶段<br/>报告自动化生命周期阻塞"])
  E -->|是| G["同一次续办进入实现、验证、造数与部署"]
  G --> H["执行期间不重建同目的心跳"]
  H --> I["完成后报告结果"]
  I --> J["只有用户再次要求等待<br/>才创建新的心跳"]
  class F diagramBranchTerminal
  class blocked diagramWarningWire`

export function upsertOperation(operations, operation) {
  const currentOperations = Array.isArray(operations) ? operations : []
  if (!operation) return currentOperations
  return [
    operation,
    ...currentOperations.filter((item) => item.id !== operation.id),
  ]
}

export function StatusTag({ status }) {
  const presentation = deliveryStatusPresentation(status)
  return <Tag color={presentation.color}>{presentation.label}</Tag>
}

export function OperationMetricItem({ label, value }) {
  return (
    <div>
      <Text type="secondary">{label}</Text>
      <Text strong>{value}</Text>
    </div>
  )
}

export function issueDescription(issues = []) {
  if (!Array.isArray(issues) || issues.length === 0) return ''
  return issues.map((issue) => issue.message).join('；')
}

export function operationActionLabel(
  action,
  promotionMode = null,
  target = ''
) {
  if (action === 'release') return '发布制品'
  if (action === 'promote' && promotionMode === 'initialize') {
    return '首次部署'
  }
  if (action === 'promote') return '部署指定版本'
  if (action === 'rebuild-database') {
    return target === 'customer-test-133'
      ? '清空并重建测试数据'
      : '重建目标数据'
  }
  return '回滚版本'
}

export function deliveryTargetLabel(targetKey) {
  if (targetKey === 'gitlab-release') return 'GitLab Release'
  if (targetKey === 'github-release') return 'GitHub 历史 Release'
  return (
    DEV_DELIVERY_TARGETS.find((target) => target.key === targetKey)?.label ||
    targetKey ||
    '目标未证明'
  )
}

export function operationUpdateAction(operation) {
  return operation?.terminal ? '完成于' : '更新于'
}

export function operationHistoryStatePresentation(state) {
  return (
    {
      loading: { label: '加载中', color: 'processing' },
      normal: { label: '已读回', color: 'success' },
      empty: { label: '暂无记录', color: 'default' },
      failure: { label: '不可读', color: 'error' },
      stale: { label: '上次结果', color: 'warning' },
    }[state] || { label: '不可读', color: 'error' }
  )
}

const releaseBranches = [
  { label: '条件齐全', action: '继续核对授权', color: 'success', next: '确认本次操作的授权范围，通过后才可进入正式入口。' },
  { label: '缺少回执', action: '暂停并补证', color: 'warning', next: '先查原回执，补齐同一提交的证据后回到缺项复核。' },
  { label: '存在冲突', action: '必须停止', color: 'error', next: '查明冲突并处理后，从第 1 步重新核对。不要重复执行。' },
]
const releaseChecks = [
  ['工作区和版本', '工作区干净，本地与 origin/main 的完整 SHA 一致。', '提交身份未读回。', '有未提交改动、SHA 不一致或结果属于其他提交。'],
  ['当前操作', '发布页已刷新，目标状态可读，没有未结束操作。', '当前版本或目标状态无法读回。', '有操作在执行，或结果为 failed、blocked、not_proven。'],
  ['发布依据', '本次动作要求的同版 CI、制品及目标预检均通过。创建新发布还须文档核对通过、待复核清零。', 'CI 未结束，或缺制品清单、校验和、摘要或预检回执。', 'CI 失败或取消、制品校验不一致或预检失败。'],
]

function ReleaseDecision() {
  const [selected, setSelected] = useState(null)
  const branch = releaseBranches[selected]
  return (
    <div className="erp-dev-release-tree" role="figure" aria-label="发布条件判断图">
      <div className="erp-dev-release-tree__root">发布条件核对结果 · 只读推演 <DiagramNotationHelp notation="tree" /></div>
      <div className="erp-dev-version-guide-conditions" role="group" aria-label="发布判断分支">
        {releaseBranches.map(({ label, action, color }, index) => (
          <button
            key={label}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(selected === index ? null : index)}
          >
            <Tag color={color}>{label}</Tag>
            <strong>→ {action}</strong>
          </button>
        ))}
      </div>
      <p role="status">{branch ? branch.next : '先排除冲突，再核验回执。选择分支可逐步查看条件，再次选择可查看全部。'}</p>
      <ol className="erp-dev-version-guide-steps">
        {releaseChecks.map(([title, ready, missing, conflict], index) => (
          <li key={title}>
            <span aria-hidden="true">{index + 1}</span>
            <div>
              <Text strong>{title}</Text>
              {[ready, missing, conflict].map((condition, i) => (
                selected === null || selected === i ? (
                  <Paragraph key={condition}>
                    <Tag color={releaseBranches[i].color}>{releaseBranches[i].label}</Tag>{condition}
                  </Paragraph>
                ) : null
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function ReleaseGuide() {
  const [search] = useSearchParams()
  const scope = resolveDevCustomerScope(search)
  const target = workbenchTarget(search)
  const scoped = (route) => {
    const url = target ? `${route}${route.includes('?') ? '&' : '?'}target=${target.key}` : route
    return scope.status === 'ready' ? buildDevCustomerScopedRoute(url, scope.customerKey) : url
  }
  return (
    <div className="erp-dev-version-guide-body">
      <section aria-labelledby="dev-version-guide-scope-title">
        <Title level={2} id="dev-version-guide-scope-title">
          四处操作各管什么
        </Title>
        <div className="erp-dev-version-guide-scope">
          <article>
            <Text strong>Codex / 本地终端</Text>
            <Text type="secondary">检查改动、运行测试、提交并推送代码</Text>
          </article>
          <article>
            <Text strong>GitLab 代码与 CI</Text>
            <Text type="secondary">代码真源、质量门禁和不可变 Release</Text>
          </article>
          <article>
            <Text strong>GitHub 只读镜像</Text>
            <Text type="secondary">
              供 GPT Review 和外部代码浏览，不重复跑主链 CI
            </Text>
          </article>
          <article>
            <Text strong>版本发布页面</Text>
            <Text type="secondary">核对制品、目标状态、部署和回滚回执</Text>
          </article>
        </div>
      </section>

      <section aria-labelledby="dev-version-guide-conditions-title">
        <Title level={2} id="dev-version-guide-conditions-title">
          先判断能不能继续
        </Title>
        <ReleaseDecision />
      </section>

      <section aria-labelledby="dev-version-guide-automation-title">
        <Title level={2} id="dev-version-guide-automation-title">
          自动续办怎么交接
        </Title>
        <Paragraph type="secondary">
          等待心跳只负责只读观察。条件满足后，必须先删除并读回本次心跳，再在同一次续办中进入执行阶段，避免等待任务与主执行并发或重复消耗。
        </Paragraph>
        <div className="erp-dev-version-guide-automation-flow">
          <DiagramViewer
            chart={AUTOMATION_EXECUTION_HANDOFF_FLOW}
            label="等待心跳移除与执行阶段交接流程"
          />
        </div>
        <Text type="secondary">
          本页只解释生命周期规则，不创建、删除或调度 Codex
          会话与自动化；删除失败时不得开始写入、Git 或部署动作。
        </Text>
      </section>

      <section aria-labelledby="dev-version-guide-lock-title">
        <Title level={2} id="dev-version-guide-lock-title">
          Git 索引锁怎么处理
        </Title>
        <Paragraph type="secondary">
          锁是否为空不能判断它还在使用。先识别活动 owner，再保全当前 index
          和旧候选；只有现场稳定且读回未变，才继续原来的 Git 收口。
        </Paragraph>
        <div className="erp-dev-version-guide-lock-flow">
          <DiagramViewer
            chart={GIT_INDEX_LOCK_RECOVERY_FLOW}
            label="Git index.lock 检查与恢复流程"
          />
        </div>
        <Text type="secondary">
          候选与当前 index 不同或不可解析时，隔离文件仍会保留；复核精确文件或
          hunk 后沿用已有授权继续，不因“非空锁”重复请求确认。
        </Text>
      </section>

      <section aria-labelledby="dev-version-guide-steps-title">
        <Title level={2} id="dev-version-guide-steps-title">
          交付核验入口
        </Title>
        <Space wrap role="navigation" aria-label="发布顺序相关入口">
          <DevRouteAction to={scoped(DEV_VERSION_CENTER_ROUTE)}>版本与部署</DevRouteAction>
          <DevRouteAction to={scoped(`${DEV_VERSION_CENTER_ROUTE}?view=overview`)}>候选资格</DevRouteAction>
          <DevRouteAction to={DEV_DATABASE_MIGRATION_ROUTE}>数据库迁移</DevRouteAction>
          <DevRouteAction to={scoped(`${DEV_DELIVERY_ROUTE}?view=environments`)}>环境核验</DevRouteAction>
          <DevRouteAction to={scoped(DEV_DRILL_RECOVERY_ROUTE)}>安全与恢复</DevRouteAction>
        </Space>
      </section>

      <section id="dev-version-guide-boundary" aria-label="发布边界与结果核验">
        <Alert
          type="warning"
          showIcon
          message="发布前核对授权与同版证据"
          description="禁止 force push、跳过质量门禁、手工覆盖 tag 或目标页面文件、在目标服务器构建镜像、直接执行结构性 SQL、删除数据库或 volume、全局 prune，以及在结果未证明时盲目重试。"
        />
        <Paragraph type="secondary">
          按提交 SHA、GitLab 流水线、发布版本和操作 ID 核对同一次发布的回执。已有有效回执的步骤无需重复执行。
        </Paragraph>
      </section>
    </div>
  )
}
