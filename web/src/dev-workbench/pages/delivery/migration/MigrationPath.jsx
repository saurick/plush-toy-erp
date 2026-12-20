import { CheckCircleFilled, MinusCircleOutlined } from '@ant-design/icons'

const stages = ['固定候选版本', '恢复演练', '停写与恢复点', '原库迁移事务', '业务验证', '切换日常版本']

export function MigrationPath({ pathOperation, pathStatuses }) {
  return (
    <section className="erp-migration-path" aria-label="数据库升级步骤">
      <ol>
        {stages.map((title, index) => {
          const skipped = index === 3 && pathOperation?.target?.pendingFiles === 0
          const status = skipped ? 'skip' : pathOperation ? pathStatuses[index] : 'guide'
          return (
            <li key={title} data-status={status}>
              {status === 'finish' ? (
                <CheckCircleFilled className="erp-migration-success" aria-label="已验证" />
              ) : skipped ? (
                <MinusCircleOutlined aria-label="无待执行迁移" />
              ) : (
                <span className="erp-migration-number">{index + 1}</span>
              )}
              <span>{title}{skipped ? '（跳过）' : ''}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
