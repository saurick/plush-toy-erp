import { Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../../../components/WorkbenchPattern.jsx'
import { DrillRow } from './shared.jsx'

export function DrillsPanel({
  scope,
  activeView,
  overview,
  onOpenDrill,
  hasSummary,
  reading,
  stale,
}) {
  const featured = hasSummary && !reading && !stale ? overview.next : null
  return (
    <section
      hidden={activeView !== 'drills'}
      id="dev-recovery-panel-drills"
      role="tabpanel"
      aria-labelledby="dev-recovery-tab-drills"
      className="erp-dev-recovery-sections"
    >
      <WorkbenchSection
        separate
        aria-label="当前演练建议"
        controls={(
          <WorkbenchToolbar>
            {scope}
            {featured && (
              <ToolbarButton onClick={(event) => onOpenDrill(featured.key, event.currentTarget)}>查看步骤与条件</ToolbarButton>
            )}
          </WorkbenchToolbar>
        )}
      >
        {reading ? (
          <WorkbenchNotice tone="loading" title="正在核验目标与演练回执" description="核验完成后显示建议，期间可查看各项演练的目的和风险。" />
        ) : stale || !hasSummary ? (
          <WorkbenchNotice
            title="暂不提供演练建议"
            description={stale ? '本次未取得最新结果，下方仅供查阅上次记录。' : '请先确认客户并刷新目标核验。'}
          />
        ) : featured ? (
          <>
            <WorkbenchFacts
              className="erp-dev-delivery-summary"
              items={[
                { label: '目标', value: overview.target.label },
                { label: '演练', value: featured.title },
                { label: '证据状态', value: <Tag color={featured.statusPresentation.color}>{featured.statusPresentation.label}</Tag> },
                { label: '操作风险', value: <Tag color={featured.riskPresentation.color}>{featured.riskPresentation.label}</Tag> },
              ]}
            />
            <WorkbenchFacts
              layout="rows"
              items={[
                { label: '推荐原因', value: featured.evidenceState.note },
                { label: '下一步', value: featured.nextStep },
              ]}
            />
            {featured.evidenceState.at ? (
              <DevTimestamp value={featured.evidenceState.at} action="核验于" />
            ) : null}
          </>
        ) : (
          <WorkbenchNotice title="已开放项目的近期证据齐备" description="按计划复核。版本、服务器或备份方式变化后需重新核验。" />
        )}
        <WorkbenchSection
          flat
          title="演练清单"
          description="普通成功部署不自动算作演练。禁止对当前试用或正式环境临时注入故障。"
          className="erp-dev-recovery-catalog"
        >
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable
              className="erp-dev-tool-table erp-dev-recovery-table"
              aria-label="演练清单"
            >
              <colgroup>
                <col style={{ width: '10%' }} />
                <col style={{ width: '50%' }} />
                <col style={{ width: '40%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">优先级</th>
                  <th scope="col">演练</th>
                  <th scope="col">状态与风险</th>
                </tr>
              </thead>
              <tbody>
                {overview.drills.map((drill) => (
                  <DrillRow
                    key={drill.key}
                    drill={drill}
                    reading={reading}
                    recommended={drill === featured}
                    stale={stale}
                    onOpen={onOpenDrill}
                  />
                ))}
              </tbody>
            </AppReadTable>
          </div>
        </WorkbenchSection>
      </WorkbenchSection>
    </section>
  )
}
