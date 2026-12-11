import { useState } from 'react'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { WorkbenchFacts } from './WorkbenchPattern.jsx'

const UPGRADE_FLOW = `flowchart TB
  candidate("固定候选版本<br/>在演练库升级并验证")
  maintenance("确认后暂停相关写入<br/>复核状态，准备最新恢复点")
  transaction("原库的数据库事务<br/>BEGIN → 迁移 SQL → COMMIT")
  verify("启动新版本<br/>验证登录与关键业务")
  rollback("回滚本次事务<br/>核实后恢复匹配的日常版本")
  activate("切换日常版本<br/>恢复正常使用")
  recovery("保持维护状态<br/>修复启动或按成套恢复方案处理")

  candidate --> maintenance --> transaction
  transaction -->|提交成功| verify
  transaction rollbackWire@-.->|"事务内失败，未提交"| rollback
  verify -->|验证通过| activate
  verify recoveryWire@-.->|"提交后验证失败"| recovery

  classDef transactionBoundary stroke-width:2px,stroke-dasharray:5 4
  class transaction transactionBoundary
  class rollback,recovery diagramWarning
  class rollbackWire,recoveryWire diagramWarningWire
`

const UPGRADE_STEPS = [
  { id: 'candidate', label: '固定候选版本', description: '在隔离演练库核对当前结构、待迁移序列和业务验证。' },
  { id: 'maintenance', label: '暂停写入与准备恢复点', description: '升级计划确认前复核目标和恢复点。以本页准备结果及备份读回为准。' },
  { id: 'transaction', label: '数据库迁移事务', description: '核对迁移记录、当前结构版本与计划版本。确认提交结果后再继续。' },
  { id: 'verify', label: '重启与验证', description: '读回运行版本、就绪、登录与关键业务。' },
  { id: 'rollback', label: '提交前失败', description: '核对数据库实际状态及本次事务回滚，再决定恢复匹配的运行版本。' },
  { id: 'activate', label: '恢复日常使用', description: '确认新运行版本与结构匹配，按同次操作回执核对恢复结果。' },
  { id: 'recovery', label: '提交后验证失败', description: '保持维护状态，核对已提交迁移与成套恢复证据。' },
]

export default function DevDatabaseMigrationFlow() {
  const [step, select] = useState('candidate')
  const selected = UPGRADE_STEPS.find(({ id }) => id === step)
  return (
    <section className="erp-dev-reading-section erp-dev-static-guidance">
      <h3>事务与恢复边界</h3>
      <div className="erp-dev-database-migration-guide__content">
        <figure className="erp-dev-database-migration-guide__diagram">
          <figcaption>
            虚线框只覆盖原库迁移事务，恢复演练、业务验证和版本切换均在事务之外。无待执行迁移时跳过事务。
            实际进展以页面步骤和操作记录为准，步骤仅在有完成证据时标为完成。
          </figcaption>
          <MermaidDiagram
            chart={UPGRADE_FLOW}
            label="数据库完整升级流程图"
            showSourceOnError={false}
            flowchartHtmlLabels={false}
            interactiveNodes={UPGRADE_STEPS}
            selectedNodeId={step}
            onNodeSelect={select}
          />
          <WorkbenchFacts items={[
            { label: '所选环节', value: selected.label },
            { label: '核对依据', value: selected.description },
          ]}
          />
        </figure>
        <div className="erp-dev-database-migration-guide__notes">
          <p>
            <strong>提交前失败：</strong>
            未执行迁移时原库不变；事务内失败会回滚本次事务，核实后才恢复与原库匹配的日常版本。
          </p>
          <p>
            <strong>提交后验证失败：</strong>
            已提交的迁移不能再用 ROLLBACK
            撤销。先修复已验证版本的启动；确需退回时，按成套恢复方案处理数据库、附件、配置和程序版本。
          </p>
          <p>
            <strong>提交结果不明：</strong>
            保持相关写入暂停，先只读核对迁移记录和实际状态，不自动重试，也不假定已经回滚。
          </p>
        </div>
      </div>
    </section>
  )
}
