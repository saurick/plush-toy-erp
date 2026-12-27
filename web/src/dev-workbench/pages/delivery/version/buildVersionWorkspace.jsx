import { useState } from 'react'
import { Alert, Space, Tag, Typography } from 'antd'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SearchInput from '@/common/components/SearchInput'
import DevDeploymentTopology from '../../../components/DevDeploymentTopology.jsx'
import { DevReadingLink } from '../../../components/DevReadingNavigation.jsx'
import {
  OPERATION_HISTORY_RESULT_OPTIONS,
  OPERATION_HISTORY_ACTION_OPTIONS,
  OPERATION_HISTORY_TARGET_OPTIONS,
} from './shared.jsx'
import WorkbenchRecordList from '../../../components/WorkbenchRecordList.jsx'
import {
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS,
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_OVERVIEW,
  DEV_VERSION_CENTER_VIEW_TOPOLOGY,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  deliveryReadOnlyReleasePresentation,
  formatDeliveryDuration,
  formatDeliveryText,
  shortGitSha,
} from '../../../config/devDelivery.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../../../components/WorkbenchPattern.jsx'
import { buildDevRecoveryOverview } from '../../../config/devRecovery.mjs'
import { DEV_DRILL_RECOVERY_ROUTE, DEV_TESTING_ROUTE } from '../../../config/devRoutes.mjs'

const { Text } = Typography

const VERSION_TOPOLOGY_ID = 'version-deployment-topology'
const VERSION_ARTIFACTS_ID = 'version-release-artifacts'

function VersionRecords({ columns, dataSource, loading, ...props }) {
  const [sha, setSha] = useState(null)
  const current = !loading && dataSource.find((row) => row.gitSha === sha)
  if (sha && !current) setSha(null)
  return (
    <>
      <WorkbenchRecordList
        {...props}
        columns={columns}
        dataSource={dataSource}
        loading={loading}
        selectedKey={current?.gitSha}
        onOpen={(row) => setSha(row.gitSha)}
        actionLabel="查看版本与制品"
      />
      <AppPanel
        title={current && `版本与制品 · ${current.version}`}
        open={Boolean(current)}
        onClose={() => setSha(null)}
        destroyOnHidden
      >
        {current && (
          <WorkbenchFacts
            layout="rows"
            items={columns.filter((column) => column.key !== 'version').map((column) => ({
              key: column.key,
              label: column.title,
              inSource: !column.detailValue,
              value: column.detailValue ? column.detailValue(current) : column.render(current[column.dataIndex], current),
            }))}
          />
        )}
      </AppPanel>
    </>
  )
}

const historyGroups = [
  ['passed', '通过', 'var(--ant-color-success, #389e0d)'],
  ['failed', '失败', 'var(--ant-color-error, #cf1322)'],
  ['blocked', '阻断', 'var(--ant-color-warning, #d48806)'],
  ['not_proven', '未证明', 'var(--erp-primary)'],
  ['abandoned', '已放弃', 'var(--erp-text-muted)'],
  ['invalidated', '已失效', 'var(--ant-purple-6, #722ed1)'],
]

function HistoryDistribution({ result, current }) {
  const segments = historyGroups.map(([key, label, color]) => ({
    key, label, color, count: result.statistics.counts[key],
  })).filter(({ count }) => count > 0)
  const complete = segments.reduce((sum, { count }) => sum + count, 0) === result.matched
  return (
    <>
      {current && complete ? (
        <span
          className="erp-dev-history-distribution"
          role="img"
          aria-label={`筛选结果分布，共 ${result.matched} 条`}
        >
          {segments.map(({ key, label, color, count }) => (
            <span
              key={key}
              title={`${label} ${count} / ${result.matched}`}
              style={{ background: color, flexGrow: count }}
            />
          ))}
        </span>
      ) : null}
      {segments.map(({ key, label, color, count }) => (
        <Text key={key}>
          <i className="erp-dev-history-marker" aria-hidden="true" style={{ background: color }} />
          {label} {count}
        </Text>
      ))}
    </>
  )
}

export function buildVersionWorkspace({
  activeView,
  notices,
  versionPagination,
  historyPagination,
  clearOperationHistoryFilters,
  environmentSearch,
  recoverySearch,
  deliveryProviderName,
  filteredHistoryOperations,
  hasOperationHistoryFilters,
  historyResult,
  historyLoading,
  retryHistory,
  historyTableRef,
  initialLoading,
  loadError,
  operationColumns,
  operationDetail,
  openOperationDetail,
  operationHistoryFilters,
  operationHistoryPresentation,
  operationHistoryState,
  checks,
  selectedTargetDefinition,
  summary,
  summaryFresh,
  target,
  updateOperationHistoryFilter,
  versionColumns,
  versionOverview,
  versionTableRef,
  versionRows,
  filteredVersions,
  versionFilters,
}) {
  const historyScope = OPERATION_HISTORY_TARGET_OPTIONS.find(
    (option) => option.value === operationHistoryFilters.target
  )
  const sharedReleaseHistory =
    operationHistoryFilters.target.endsWith('-release')
  const repository = summary?.repository
  const candidate = repository?.dirty === false
    ? versionRows.find(({ gitSha }) => gitSha === repository.commit)
    : null
  const runtime = target?.remote?.runtime
  const running = versionRows.find(({ gitSha }) => gitSha === runtime?.serverSha)
  const { preflightPresentation, entryPresentation } = checks
  const recovery = summary && buildDevRecoveryOverview(summary)
  const recoveryDrill = recovery?.target.key === selectedTargetDefinition.key
    ? recovery.drills.find(({ key }) => key === 'backup-restore-isolated')
    : null
  const recoveryNote = initialLoading ? '正在核对' : !summaryFresh && recoveryDrill ? '上次读回，待重新核对' : recoveryDrill?.evidenceState.note || '尚未取得此目标的隔离恢复回执'
  const recoveryLink = recoverySearch ? (
    <DevReadingLink buttonType="default" to={`${DEV_DRILL_RECOVERY_ROUTE}?${recoverySearch}`} fromLabel="候选资格">查看恢复回执</DevReadingLink>
  ) : null
  const historyStatistics = (
    <div
      className="erp-dev-operation-history-summary"
      role="group"
      aria-label="当前筛选的操作统计"
    >
      <Text type="secondary" aria-live="polite">
        {!historyResult
          ? historyLoading
            ? '正在读取记录'
            : '记录暂不可读'
          : hasOperationHistoryFilters
            ? `匹配 ${historyResult.matched} / 共 ${historyResult.total} 条记录`
            : `共 ${historyResult.total} 条记录`}
      </Text>
      {historyResult?.matched > 0 ? (
        <>
          <HistoryDistribution result={historyResult} current={operationHistoryState === 'normal'} />
          {historyResult.statistics.passedDurationSamples > 0 ? (
            <Text type="secondary">
              成功操作耗时中位数{' '}
              {formatDeliveryDuration(
                historyResult.statistics.passedDurationMedianMs
              )}
              （{historyResult.statistics.passedDurationSamples}{' '}
              次，含等待）
            </Text>
          ) : null}
        </>
      ) : null}
    </div>
  )
  const historyControls = activeView === DEV_VERSION_CENTER_VIEW_HISTORY ? (
    <WorkbenchToolbar
      className="erp-dev-operation-history-filters"
      role="search"
      aria-label="筛选发布与部署记录"
      actions={
        <>
          <div className="erp-dev-operation-history-filter-field erp-dev-operation-history-filter-field--keyword">
            <SearchInput
              aria-label="搜索版本、SHA 或操作 ID"
              placeholder="版本 / SHA / 操作 ID"
              searchHint="可搜索：版本、SHA、操作 ID，支持完整内容或前缀"
              value={operationHistoryFilters.keyword}
              maxLength={128}
              allowClear
              onSearch={(value) =>
                updateOperationHistoryFilter(
                  DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS.keyword,
                  value,
                  { replace: true }
                )
              }
            />
          </div>
          <div className="erp-dev-operation-history-actions">
            <ToolbarButton onClick={retryHistory} disabled={historyLoading}>
              {['failure', 'stale'].includes(operationHistoryState)
                ? '重试读取'
                : '刷新记录'}
            </ToolbarButton>
            <ToolbarButton
              disabled={!hasOperationHistoryFilters}
              onClick={clearOperationHistoryFilters}
            >
              清空筛选
            </ToolbarButton>
          </div>
        </>
      }
    >
      <div className="erp-dev-operation-history-result">
        <Text type="secondary">结果</Text>
        <FilterChipGroup
          aria-label="筛选结果"
          value={operationHistoryFilters.result}
          options={OPERATION_HISTORY_RESULT_OPTIONS}
          onChange={(value) =>
            updateOperationHistoryFilter(
              DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS.result,
              value
            )
          }
        />
      </div>
      <div className="erp-dev-operation-history-filter-field erp-dev-operation-history-filter-field--action">
        <FixedFilterPicker
          label="动作"
          emptyValue={DEV_VERSION_CENTER_HISTORY_FILTER_ALL}
          emptyLabel="全部动作"
          value={operationHistoryFilters.action}
          options={OPERATION_HISTORY_ACTION_OPTIONS.filter((option) =>
            sharedReleaseHistory
              ? option.value === 'release'
              : option.value !== 'release'
          )}
          onChange={(value) =>
            updateOperationHistoryFilter(
              DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS.action,
              value
            )
          }
        />
      </div>
      <div className="erp-dev-operation-history-filter-field erp-dev-operation-history-filter-field--target">
        <FixedFilterPicker
          label="记录归属"
          value={operationHistoryFilters.target}
          options={OPERATION_HISTORY_TARGET_OPTIONS}
          onChange={(value) =>
            updateOperationHistoryFilter(
              DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS.target,
              value
            )
          }
        />
      </div>
    </WorkbenchToolbar>
  ) : null
  const items = [
    {
      key: DEV_VERSION_CENTER_VIEW_VERSIONS,
      label: '版本与部署',
      children: (
        <section
          className="erp-dev-version-tab erp-dev-version-tab--versions"
          aria-label="版本与部署"
        >
          {activeView === DEV_VERSION_CENTER_VIEW_VERSIONS ? notices : null}
          <WorkbenchSection
            flat
            title="当前候选与目标"
            description={summary && !summaryFresh ? '上次读回 · 正在等待最新核对' : undefined}
            tools={environmentSearch && (
              <DevReadingLink buttonType="default" to={`${DEV_TESTING_ROUTE}?${environmentSearch}`} fromLabel="版本与部署">核对环境</DevReadingLink>
            )}
          >
            <WorkbenchFacts
              className="erp-dev-delivery-summary"
              items={[
                {
                  label: '工作区',
                  value: repository?.commit ? (
                    <Space wrap size={6}>
                      <code title={repository.commit}>{shortGitSha(repository.commit)}</code>
                      {repository.dirty ? <Tag color="warning">未提交改动</Tag>
                        : candidate ? <Tag>{candidate.version}{candidate.retention?.state === 'cleaned' ? ' · 已清理' : ''}</Tag>
                          : <Tag>无对应制品</Tag>}
                    </Space>
                  ) : '尚未读回',
                },
                {
                  label: formatDeliveryText(`${selectedTargetDefinition.shortLabel}运行版本`),
                  value: runtime?.serverSha ? (
                    <Space wrap size={6}>
                      {running && <Text strong>{running.version}</Text>}
                      <code title={runtime.serverSha}>{shortGitSha(runtime.serverSha)}</code>
                      {repository?.commit && repository.commit !== runtime.serverSha && <Tag color="warning">与工作区提交不同</Tag>}
                    </Space>
                  ) : '尚未读回',
                },
                { label: '目标预检', value: <Tag color={preflightPresentation.color}>{preflightPresentation.label}</Tag> },
                { label: '公网入口', value: <Tag color={entryPresentation.color}>{entryPresentation.label}</Tag> },
                { label: '目标库结构', value: runtime?.migrationVersion || '尚未读回' },
              ]}
            />
          </WorkbenchSection>
          <div ref={versionTableRef} id={VERSION_ARTIFACTS_ID} tabIndex={-1} className="erp-dev-version-artifacts">
            <WorkbenchSection
              flat
              aria-label="版本与制品"
              className="erp-dev-version-table-card"
            >
              <VersionRecords
                aria-label="版本与制品清单"
                embeddedTitle="版本与制品"
                filters={(
                  <Space wrap size={[12, 6]}>
                    <FilterChipGroup
                      aria-label="制品范围"
                      value={versionFilters.value}
                      options={versionFilters.options}
                      onChange={versionFilters.onChange}
                    />
                    <SearchInput
                      aria-label="搜索版本或提交"
                      placeholder="版本 / SHA"
                      searchHint="可搜索：版本号、提交 SHA，支持部分内容"
                      value={versionFilters.query}
                      maxLength={128}
                      allowClear
                      submitOnClear
                      onSearch={versionFilters.onSearch}
                    />
                  </Space>
                )}
                key={JSON.stringify([selectedTargetDefinition.key, versionFilters.value, versionFilters.query, versionPagination.current, versionPagination.pageSize])}
                rowKey="gitSha"
                columns={versionColumns}
                dataSource={filteredVersions}
                loading={initialLoading}
                pagination={versionPagination}
                emptyDescription={
                  versionRows.length ? '没有匹配的版本，请调整范围或搜索内容'
                    : loadError && !summary ? '版本读取失败，请刷新重试'
                      : summary?.releaseVersionPolicy ? formatDeliveryText(`尚无完整${deliveryProviderName}不可变发布版本`)
                        : deliveryReadOnlyReleasePresentation(summary).title
                }
                scroll={{ y: 'max(240px, calc(100dvh - 420px))' }}
              />
            </WorkbenchSection>
          </div>
        </section>
      ),
    },
    {
      key: DEV_VERSION_CENTER_VIEW_TOPOLOGY,
      label: '部署拓扑',
      children: activeView === DEV_VERSION_CENTER_VIEW_TOPOLOGY ? (
        <div className="erp-dev-version-tab erp-workbench-stack">
          {notices}
          {environmentSearch && (
            <DevDeploymentTopology
              id={VERSION_TOPOLOGY_ID}
              target={selectedTargetDefinition}
              runtime={runtime}
              publicEntry={target?.remote?.publicEntry}
              stale={!summaryFresh}
              environmentSearch={environmentSearch}
            />
          )}
        </div>
      ) : null,
    },
    {
      key: DEV_VERSION_CENTER_VIEW_OVERVIEW,
      label: '发布检查',
      children: activeView === DEV_VERSION_CENTER_VIEW_OVERVIEW ? (
        <section
          className="erp-dev-version-tab erp-dev-version-tab--overview"
          aria-label="发布检查"
        >
          {notices}
          {versionOverview}
          <WorkbenchSection flat className="erp-dev-version-prerequisites" title="准备条件" tools={recoveryLink}>
            <div className="erp-dev-tool-table-wrap">
              <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="准备条件清单">
                <thead><tr><th scope="col">核对项</th><th scope="col">现有证据</th></tr></thead>
                <tbody>
                  <tr><th scope="row">成套备份与隔离恢复</th><td>{recoveryNote}</td></tr>
                  <tr><th scope="row">期初库存与未结账款</th><td>承接真实存量时另行对账，当前未接入对账回执。</td></tr>
                  <tr><th scope="row">岗位验收与签收</th><td>待取证 · 以固定版本的客户岗位实办与签收记录为准。</td></tr>
                </tbody>
              </table>
            </div>
          </WorkbenchSection>
        </section>
      ) : null,
    },
    {
      key: DEV_VERSION_CENTER_VIEW_HISTORY,
      label: '操作记录',
      children: (
        <section
          ref={historyTableRef}
          className="erp-dev-version-tab erp-dev-version-tab--history"
          aria-label="操作记录"
        >
          <WorkbenchSection
            flat
            title={`${historyScope?.label || '当前环境'}${sharedReleaseHistory ? '发布' : '部署'}记录（已结束）`}
            className="erp-dev-version-table-card"
            tools={
              <Tag color={operationHistoryPresentation.color}>
                {operationHistoryPresentation.label}
              </Tag>
            }
          >
            {activeView === DEV_VERSION_CENTER_VIEW_HISTORY ? notices : null}
            {operationHistoryFilters.target === 'test-133' ? (
              <Alert
                type="info"
                showIcon
                message="原始目标已退役；此处仅保留当时的部署记录，不计入当前 demo、test 或 erp，也不能再次执行。"
              />
            ) : null}
            {sharedReleaseHistory ? (
              <Alert
                type="info"
                showIcon
                message="制品供各环境部署使用；各环境的部署结果在各自记录中查看。"
              />
            ) : null}
            {['partial', 'unavailable'].includes(
              historyResult?.integrity.archiveStatus
            ) ? (
              <Alert
                type="warning"
                showIcon
                message="GitLab 归档回执未完整读回"
                description="当前仍可查看本机已校验记录，列表和统计可能不完整；重新读取成功前，不能确认缺少记录的环境验证已通过。"
              />
            ) : null}
            {historyResult &&
            (historyResult.integrity.unreadableOperations > 0 ||
              historyResult.integrity.unreadableRequests > 0) ? (
                <Alert
                  type="warning"
                  showIcon
                  message="部分记录未通过完整性校验"
                  description={`操作记录 ${historyResult.integrity.unreadableOperations} 条、请求索引 ${historyResult.integrity.unreadableRequests} 条暂不可读；当前列表或统计可能不完整。修复原始记录后可重新读取。`}
                />
            ) : null}
            {operationHistoryState === 'stale' ? (
              <Alert
                type="warning"
                showIcon
                message="当前显示上次成功读回的操作记录"
                description="最新操作记录不可读或仍在重新核对；当前统计对应上次读回结果。"
              />
            ) : null}
            {operationHistoryState === 'failure' ? (
              <Alert
                type="error"
                showIcon
                message="控制台操作记录当前不可读"
                description="请重试读取；读取失败不表示当前环境没有记录。"
              />
            ) : null}
            {operationHistoryState === 'failure' ? historyStatistics : (
              <WorkbenchRecordList
                aria-label="发布与部署操作记录"
                embeddedTitle="操作回执"
                beforeTable={historyStatistics}
                selectedKey={operationDetail?.id}
                onOpen={openOperationDetail}
                actionLabel="查看操作回执"
                rowKey="id"
                columns={operationColumns}
                dataSource={filteredHistoryOperations}
                loading={historyLoading}
                pagination={historyPagination}
                emptyDescription={
                        hasOperationHistoryFilters
                          ? '没有符合筛选条件的记录，请调整或清空上方条件'
                          : sharedReleaseHistory
                            ? '尚无已结束的制品发布记录'
                            : '当前环境尚无已结束的部署、数据清空重建或回滚记录'
                }
                scroll={{ x: 980 }}
              />
            )}
          </WorkbenchSection>
        </section>
      ),
    },
  ]
  return { items, historyControls }
}
