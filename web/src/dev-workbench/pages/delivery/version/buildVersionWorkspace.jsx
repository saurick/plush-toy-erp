import { Alert, Button, Space, Tag, Typography } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { DevReadingLink } from '../../../components/DevReadingNavigation.jsx'
import {
  OPEN_OPERATION_STATUSES,
  OPERATION_HISTORY_RESULT_OPTIONS,
  OPERATION_HISTORY_ACTION_OPTIONS,
  OPERATION_HISTORY_TARGET_OPTIONS,
} from './shared.jsx'
import Table from '@/common/components/table/AppTable'
import { DEV_PAGINATION } from '../../../config/devPagination.mjs'
import { DeliveryTaskPath } from '../DeliveryTaskPath.jsx'
import DevStaticGuidance from '../../../components/DevStaticGuidance.jsx'
import DevPipelineTimingPanel, {
  DevPipelineStatusStrip,
} from '../../../components/DevPipelineTimingPanel.jsx'
import {
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS,
  DEV_VERSION_CENTER_HISTORY_PAGE_SIZE,
  DEV_VERSION_CENTER_VERSION_PAGE_SIZE,
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_OVERVIEW,
  DEV_VERSION_CENTER_VIEW_PIPELINE,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  deliveryReadOnlyReleasePresentation,
  deliveryReleaseEvidenceDescription,
  formatDeliveryDuration,
  shortGitSha,
} from '../../../config/devDelivery.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../../../components/WorkbenchPattern.jsx'
import { versionRetention } from '../../../config/devRetention.mjs'
import { buildDevRecoveryOverview } from '../../../config/devRecovery.mjs'
import { DEV_DRILL_RECOVERY_ROUTE, DEV_TESTING_ROUTE } from '../../../config/devRoutes.mjs'

const { Text, Link } = Typography

const VERSION_ARTIFACTS_ID = 'version-release-artifacts'

export function buildVersionWorkspace({
  activeView,
  notices,
  changeTablePage,
  clearOperationHistoryFilters,
  databaseRebuildPanel,
  environmentSearch,
  recoverySearch,
  deliveryProviderName,
  filteredHistoryOperations,
  hasOperationHistoryFilters,
  historyResult,
  historyLoading,
  retryHistory,
  historyPage,
  historyTableRef,
  initialLoading,
  loadError,
  operationColumns,
  operationHistoryFilters,
  operationHistoryPresentation,
  operationHistoryState,
  operations,
  selectedTargetDefinition,
  setHistoryPage,
  setVersionPage,
  summary,
  summaryFresh,
  target,
  updateOperationHistoryFilter,
  versionColumns,
  versionOverview,
  versionPage,
  versionTableRef,
  versions,
}) {
  const historyScope = OPERATION_HISTORY_TARGET_OPTIONS.find(
    (option) => option.value === operationHistoryFilters.target
  )
  const sharedReleaseHistory =
    operationHistoryFilters.target.endsWith('-release')
  const versionRows = versions.map((version) => ({ ...version, retention: versionRetention(version, summary) }))
  const repository = summary?.repository
  const candidate = repository?.dirty === false
    ? versionRows.find(({ gitSha }) => gitSha === repository.commit)
    : null
  const candidateAction = candidate && versionColumns.find(({ key }) => key === 'actions')?.render(null, candidate)
  const runtime = target?.remote?.runtime
  const recovery = summary && buildDevRecoveryOverview(summary)
  const recoveryDrill = recovery?.target.key === selectedTargetDefinition.key
    ? recovery.drills.find(({ key }) => key === 'backup-restore-isolated')
    : null
  const recoveryLink = recoverySearch ? (
    <DevReadingLink to={`${DEV_DRILL_RECOVERY_ROUTE}?${recoverySearch}`} fromLabel="版本与部署">查看恢复回执</DevReadingLink>
  ) : null
  return [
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
            title="当前候选与目标"
            id="version-deployment-topology"
            description={summary && !summaryFresh ? '上次读回 · 正在等待最新核对' : undefined}
            tools={(
              <>
                {candidateAction}
                {environmentSearch ? <DevReadingLink to={`${DEV_TESTING_ROUTE}?${environmentSearch}`} fromLabel="版本与部署">核对环境</DevReadingLink> : null}
                <Link href={`#${VERSION_ARTIFACTS_ID}`}>查看版本与部署操作</Link>
              </>
            )}
          >
            <WorkbenchFacts
              className="erp-dev-delivery-summary"
              items={[
              {
                label: '工作区源码',
                value: repository?.commit ? (
                  <><code title={repository.commit}>{shortGitSha(repository.commit)}</code>{repository.dirty ? ' · 含未提交改动' : null}</>
                ) : '尚未读回',
              },
              {
                label: '对应制品',
                value: candidate ? (
                  <><Link href={candidate.url} target="_blank" rel="noopener noreferrer">{candidate.version}</Link>{' · '}{candidate.retention?.state === 'cleaned' ? '制品文件已清理' : deliveryReleaseEvidenceDescription(candidate)}</>
                ) : repository?.dirty ? '当前工作区与固定制品未绑定'
                  : summary ? '尚未取得同提交制品' : '尚未读回',
              },
              {
                label: selectedTargetDefinition.label,
                value: runtime?.serverSha ? <code title={runtime.serverSha}>{shortGitSha(runtime.serverSha)}</code> : '运行版本尚未读回',
              },
              { label: '目标库结构', value: runtime?.migrationVersion || '尚未读回' },
            ]}
            />
          </WorkbenchSection>
          {activeView === DEV_VERSION_CENTER_VIEW_VERSIONS ? (
            <WorkbenchSection flat title="准备条件清单" description="按所选部署环境查看证据，执行资格以正式门禁为准。">
              <div className="erp-dev-tool-table-wrap">
                <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="准备条件清单">
                  <thead><tr><th scope="col">核对项</th><th scope="col">现有证据</th><th scope="col">查阅</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">成套备份与隔离恢复</th><td>{initialLoading ? '正在核对' : !summaryFresh && recoveryDrill ? '上次读回，待重新核对' : recoveryDrill?.evidenceState.note || '尚未取得此目标的隔离恢复回执'}</td><td>{recoveryLink}</td></tr>
                    <tr><th scope="row">期初库存与未结账款</th><td>承接真实存量时另行对账，当前未接入对账回执。</td><td>待取证</td></tr>
                    <tr><th scope="row">岗位验收与签收</th><td>以固定版本的客户岗位实办与签收记录为准。</td><td>待取证</td></tr>
                  </tbody>
                </table>
              </div>
            </WorkbenchSection>
          ) : null}
          {activeView === DEV_VERSION_CENTER_VIEW_VERSIONS ? (
            <DevStaticGuidance title="候选版本资格">
              {versionOverview}
              {databaseRebuildPanel}
            </DevStaticGuidance>
          ) : null}
          <div ref={versionTableRef} id={VERSION_ARTIFACTS_ID} tabIndex={-1} className="erp-dev-version-artifacts">
            <WorkbenchSection
              title="版本与制品"
              className="erp-dev-version-table-card"
              tools={
                <Space size={[12, 4]} wrap>
                  <Text type="secondary">制品保留最近 7 份 · 历史记录保留</Text>
                </Space>
              }
            >
              <Table
                rowKey="gitSha"
                columns={versionColumns}
                dataSource={versionRows}
                loading={initialLoading}
                pagination={{
                  ...DEV_PAGINATION,
                  current: versionPage,
                  pageSize: DEV_VERSION_CENTER_VERSION_PAGE_SIZE,
                  hideOnSinglePage: true,
                  onChange: (nextPage) =>
                    changeTablePage(setVersionPage, versionTableRef, nextPage),
                }}
                locale={{
                  emptyText: (
                    <Empty
                      description={
                        loadError && !summary
                          ? '版本读取失败，请刷新重试'
                          : summary?.releaseVersionPolicy
                            ? `尚无完整${deliveryProviderName}不可变发布版本`
                            : deliveryReadOnlyReleasePresentation(summary).title
                      }
                    />
                  ),
                }}
                scroll={{ x: 980 }}
              />
            </WorkbenchSection>
          </div>
          {!operations.some((operation) =>
            OPEN_OPERATION_STATUSES.has(operation.status)
          ) ? (
            <DevStaticGuidance title="部署步骤">
              <DeliveryTaskPath
                items={[
                  { title: '选择版本' },
                  { title: '准备部署计划' },
                  { title: '确认部署并读回' },
                ]}
              />
            </DevStaticGuidance>
          ) : null}
        </section>
      ),
    },
    {
      key: DEV_VERSION_CENTER_VIEW_OVERVIEW,
      label: '发布检查',
      children: (
        <section
          className="erp-dev-version-tab erp-dev-version-tab--overview"
          aria-label="发布检查"
        >
          {activeView === DEV_VERSION_CENTER_VIEW_OVERVIEW ? notices : null}
          {activeView === DEV_VERSION_CENTER_VIEW_OVERVIEW ? <>{versionOverview}{databaseRebuildPanel}</> : null}
        </section>
      ),
    },
    {
      key: DEV_VERSION_CENTER_VIEW_PIPELINE,
      label: '发布与部署耗时',
      children: (
        <section
          className="erp-dev-version-tab erp-dev-version-tab--pipeline"
          aria-label="发布与部署耗时"
        >
          {activeView === DEV_VERSION_CENTER_VIEW_PIPELINE ? notices : null}
          <WorkbenchSection flat title="发布与部署耗时">
            <DevPipelineStatusStrip
              timings={summary?.timings}
              versions={versions}
              operations={operations}
            />
            <DevPipelineTimingPanel timings={summary?.timings} />
          </WorkbenchSection>
        </section>
      ),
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
            title={`${historyScope?.label || '当前环境'}${sharedReleaseHistory ? '发布' : '部署'}记录（已结束）`}
            className="erp-dev-version-table-card"
            tools={
              <>
                <Link
                  href={
                    historyResult?.operations?.find(
                      (operation) => operation.gitlabRecord?.environmentUrl
                    )?.gitlabRecord.environmentUrl ||
                    'https://gitlab.saurick.me/saurick/plush-toy-erp/-/environments'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  GitLab 环境部署列表
                </Link>
                <Tag color={operationHistoryPresentation.color}>
                  {operationHistoryPresentation.label}
                </Tag>
              </>
            }
          >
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
                    <Button type="link" onClick={retryHistory} disabled={historyLoading}>
                      {['failure', 'stale'].includes(operationHistoryState)
                        ? '重试读取'
                        : '刷新记录'}
                    </Button>
                    <Button
                      type="link"
                      disabled={!hasOperationHistoryFilters}
                      onClick={clearOperationHistoryFilters}
                    >
                      清空筛选
                    </Button>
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
                <FilterSelect
                  label="动作"
                  aria-label="筛选动作"
                  emptyValue={DEV_VERSION_CENTER_HISTORY_FILTER_ALL}
                  placeholder="按动作筛选"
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
                <FilterSelect
                  label="记录归属"
                  allowClear={
                    false /* 不可清空：历史查询需要明确的记录归属。 */
                  }
                  aria-label="记录归属"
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
                message="工作台操作记录当前不可读"
                description="请重试读取；读取失败不表示当前环境没有记录。"
              />
            ) : null}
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
                  {[
                    ['passed', '通过'],
                    ['failed', '失败'],
                    ['blocked', '阻断'],
                    ['not_proven', '未证明'],
                    ['abandoned', '已放弃'],
                    ['invalidated', '已失效'],
                  ]
                    .filter(([status]) => historyResult.statistics.counts[status] > 0)
                    .map(([status, label]) => (
                      <Text key={status}>
                        {label} {historyResult.statistics.counts[status]}
                      </Text>
                    ))}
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
            {operationHistoryState === 'failure' ? null : (
              <Table
                rowKey="id"
                columns={operationColumns}
                dataSource={filteredHistoryOperations}
                loading={historyLoading}
                pagination={{
                  ...DEV_PAGINATION,
                  current: historyResult?.page ?? historyPage,
                  total: historyResult?.matched ?? 0,
                  pageSize: DEV_VERSION_CENTER_HISTORY_PAGE_SIZE,
                  hideOnSinglePage: true,
                  onChange: (nextPage) =>
                    changeTablePage(setHistoryPage, historyTableRef, nextPage),
                }}
                locale={{
                  emptyText: (
                    <Empty
                      description={
                        hasOperationHistoryFilters
                          ? '没有符合筛选条件的记录，请调整或清空上方条件'
                          : sharedReleaseHistory
                            ? '尚无已结束的制品发布记录'
                            : '当前环境尚无已结束的部署、数据清空重建或回滚记录'
                      }
                    />
                  ),
                }}
                scroll={{ x: 980 }}
              />
            )}
          </WorkbenchSection>
        </section>
      ),
    },
  ]
}
