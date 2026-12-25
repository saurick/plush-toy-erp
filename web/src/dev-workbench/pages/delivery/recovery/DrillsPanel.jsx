import { Tag } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../../../components/WorkbenchPattern.jsx'
import { DrillRow } from './shared.jsx'

export function DrillsPanel({
  activeView,
  overview,
  onOpenDrill,
  hasSummary,
  stale,
}) {
  const featured = hasSummary ? overview.next : null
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
        title={stale && featured ? '上次演练建议' : '当前演练建议'}
        tools={featured ? (
          <ToolbarButton onClick={(event) => onOpenDrill(featured.key, event.currentTarget)}>查看步骤与条件</ToolbarButton>
        ) : undefined}
      >
        {featured ? (
          <>
            <WorkbenchFacts
              className="erp-dev-delivery-summary"
              items={[
              { label: '目标', value: overview.target.label },
              { label: '演练', value: featured.title },
              {
                label: '证据状态',
                value: <Tag color={stale ? 'default' : featured.statusPresentation.color}>{featured.statusPresentation.label}</Tag>,
              },
            ]}
            />
            <p className="erp-dev-delivery-muted">{featured.evidenceState.note}</p>
            {featured.evidenceState.at ? (
              <DevTimestamp value={featured.evidenceState.at} action="核验于" />
            ) : null}
          </>
        ) : <WorkbenchNotice title="尚未读回目标核验状态" description="可先从下方清单查看各项演练的适用条件。" />}
        <WorkbenchSection
          flat
          title="演练清单"
          description="普通成功部署不自动算作演练。禁止对当前试用或正式环境临时注入故障。"
          className="erp-dev-recovery-catalog"
        >
          <div className="erp-dev-tool-table-wrap">
            <table
              className="erp-dev-tool-table erp-dev-recovery-table"
              data-table-lines="appearance"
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
                    recommended={!stale && drill.key === overview.next?.key}
                    stale={stale}
                    onOpen={onOpenDrill}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </WorkbenchSection>
      </WorkbenchSection>
    </section>
  )
}
