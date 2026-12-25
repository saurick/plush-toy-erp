import { useState } from 'react'
import { Grid } from 'antd'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'

const upgradeFlow = (direction) => `flowchart ${direction}
  candidate("固定候选版本<br/>隔离升级演练")
  maintenance("复核后停写<br/>核对恢复点")
  transaction("原库迁移事务")
  verify("启动新版本<br/>验证登录与业务")
  rollback("回滚事务<br/>核实后恢复原版本")
  unknown("保持停写<br/>只读核对，不重试")
  activate("切换日常版本<br/>恢复正常使用")
  recovery("保持停写<br/>修复启动或成套恢复")

  candidate --> maintenance --> transaction
  transaction -->|提交成功| verify
  transaction rollbackWire@-.->|"提交前失败"| rollback
  transaction unknownWire@-.->|"提交结果不明"| unknown
  verify -->|验证通过| activate
  verify recoveryWire@-.->|"提交后验证失败"| recovery

  classDef transactionBoundary stroke-width:2px,stroke-dasharray:5 4
  class transaction transactionBoundary
  class rollback,recovery,unknown diagramWarning
  class rollbackWire,recoveryWire,unknownWire diagramWarningWire
`

const UPGRADE_STEPS = [
  { id: 'candidate', label: '固定候选版本', description: '在隔离演练库核对当前结构、待迁移序列和业务验证。' },
  { id: 'maintenance', label: '暂停写入与准备恢复点', description: '常规结构变更通过演练后自动停写，重新备份并验证恢复点。涉及数据风险时先审查计划。' },
  { id: 'transaction', label: '数据库迁移事务', description: 'BEGIN → 迁移 SQL → COMMIT，确认提交结果后再继续。' },
  { id: 'unknown', label: '提交结果不明', description: '暂停写入，只读核对同一次操作、迁移记录和原库状态。不能假定事务已回滚。' },
  { id: 'verify', label: '重启与验证', description: '读回运行版本、就绪、登录与关键业务。' },
  { id: 'rollback', label: '提交前失败', description: '核对数据库实际状态及本次事务回滚，再决定恢复匹配的运行版本。' },
  { id: 'activate', label: '恢复日常使用', description: '确认新运行版本与结构匹配，按同次操作回执核对恢复结果。' },
  { id: 'recovery', label: '提交后验证失败', description: '已提交的事务无法回滚。修复启动，或按恢复点成套恢复数据库、附件、配置和程序版本。' },
]

export default function DevDatabaseMigrationFlow() {
  const { xl } = Grid.useBreakpoint()
  const [step, select] = useState('candidate')
  const selected = UPGRADE_STEPS.find(({ id }) => id === step)
  return (
    <figure className="erp-migration-diagram">
      <figcaption>虚线框内为原库事务。无待执行迁移时跳过该事务。</figcaption>
      <DiagramViewer
        chart={upgradeFlow(xl ? 'LR' : 'TB')}
        label="数据库完整升级流程图"
        showSourceOnError={false}
        flowchartHtmlLabels={false}
        interactiveNodes={UPGRADE_STEPS}
        selectedNodeId={step}
        onNodeSelect={select}
      />
      <div className="erp-migration-line" aria-live="polite">
        <strong>{selected.label}</strong>
        <span>{selected.description}</span>
      </div>
      <span>仅限登记的共享开发库。本机恢复模式下点击「检查并升级」发起。常规变更自动执行，风险变更单独确认。内网只读，不接受自定义目标、账号、SQL、命令或路径，不自动重试。</span>
    </figure>
  )
}
