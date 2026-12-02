import { SafetyCertificateOutlined } from '@ant-design/icons'
import { Button, Typography } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import { DevSourceReference } from '../../../components/DevSourceReferences.jsx'
import { WorkbenchSection } from '../../../components/WorkbenchPattern.jsx'
import { DeliveryTaskPath } from '../DeliveryTaskPath.jsx'

const { Paragraph } = Typography

const INCIDENT_RUNBOOK = 'deployments/yoyoosun/runbooks/07-incident-response.md'
const SCENARIOS = [
  { key: 'unavailable',
label: '服务不可用',
checks: [
    '记录发现时间、受影响入口和当前运行版本，判断是否暂停相关操作。',
    '只读核对容器运行、健康和就绪，再按请求编号检查脱敏日志。',
    '区分入口代理、Web、Go 与依赖服务。处理后核对入口和基础业务。',
  ] },
  { key: 'version',
label: '版本不一致',
checks: [
    '核对同一目标的 Web、Go 与入口读回 SHA，记录制品清单身份。',
    '检查对应配置、结构版本和最近部署回执。确认不一致时保持现状，提交故障评审。',
    '使用固定制品和既有版本恢复流程。切回前读回一致版本与业务冒烟。',
  ] },
  { key: 'database',
label: '数据库异常',
checks: [
    '暂停受影响的写入，读回数据库健康、可用空间、连接状态与迁移版本。',
    '核对最近成套备份与隔离恢复证据，评估可恢复时间和涉及的数据。',
    '确认恢复方案和目标后进入正式流程。读回结构、附件和关键业务数据。',
  ] },
  { key: 'facts',
label: '业务事实差异',
checks: [
    '记录原单、流水或事实凭证的脱敏标识与请求编号，限制受影响业务范围。',
    '以采购、库存、出货或财务正式事实核对数量、金额和来源。保全原凭证。',
    '提交正式故障评审，采用所属业务动作的调整或冲正。验证审计与后续业务。',
  ] },
]

export function EmergencyPanel({
  activeView,
}) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const scenario = SCENARIOS.find(({ key }) => key === params.get('scenario')) || SCENARIOS[0]
  const selectScenario = (key) => {
    const next = new URLSearchParams(params)
    if (key) next.set('scenario', key)
    else next.delete('scenario')
    setParams(next, { state, preventScrollReset: true })
  }
  const download = () => {
    const checklist = [scenario.label, ...scenario.checks.map((item) => `- [ ] ${item}`), '', INCIDENT_RUNBOOK].join('\n')
    downloadBlob(new Blob([checklist], { type: 'text/plain;charset=utf-8' }), `${scenario.label}-检查清单.txt`)
  }
  return (
    <section
      hidden={activeView !== 'emergency'}
      id="dev-recovery-panel-emergency"
      role="tabpanel"
      aria-labelledby="dev-recovery-tab-emergency"
      className="erp-dev-recovery-support"
    >
      <WorkbenchSection
        flat
        title="应急检查清单"
        tools={(
          <>
            <AppSelect
              label="故障现象"
              aria-label="故障现象"
              value={scenario.key}
              options={SCENARIOS.map(({ key, label }) => ({ value: key, label }))}
              onChange={selectScenario}
            />
            <Button onClick={download}>导出检查清单</Button>
          </>
        )}
      >
        <ol>{scenario.checks.map((check) => <li key={check}>{check}</li>)}</ol>
        <DevSourceReference path={INCIDENT_RUNBOOK} label="正式故障处理指引" />
      </WorkbenchSection>
      <section className="erp-dev-recovery-emergency">
        <h2>疑似入侵或勒索时的处置</h2>
        <div className="erp-dev-recovery-emergency__content">
          <DeliveryTaskPath
            columns={2}
            ariaLabel="安全事件处置顺序"
            items={[
              {
                title: '保全证据与隔离',
                description:
                  '记录发现时间与脱敏日志，受控隔离受影响主机和账号，暂停相关写入。',
              },
              {
                title: '撤销受影响身份',
                description: '使用可信终端撤销会话，按影响范围轮换凭据。',
              },
              {
                title: '在隔离目标恢复',
                description:
                  '选取攻击前可信的数据库与附件备份，在干净目标恢复并核验。',
              },
              {
                title: '确认后切回业务',
                description:
                  '核对丢失数据、漏洞修复与业务入口，批准恢复方案后再切回。',
              },
            ]}
          />
        </div>
      </section>

      <section className="erp-dev-reading-section erp-dev-recovery-emergency">
        <h3>
          <SafetyCertificateOutlined aria-hidden="true" /> AI 不可用时的应急接管
        </h3>
        <div className="erp-dev-recovery-emergency__content">
          <Paragraph>
            继续使用 clean exact SHA、GitLab
            CI、不可变版本、固定目标和结果读回；不复制容易漂移的命令清单。
          </Paragraph>
          <Paragraph type="secondary">
            新服务器必须先登记目标。禁止对当前试用或正式环境临时注入故障。
          </Paragraph>
          <Paragraph type="secondary">
            演练结果须有正式回执；普通成功部署不自动算作演练。
          </Paragraph>
        </div>
      </section>
    </section>
  )
}
