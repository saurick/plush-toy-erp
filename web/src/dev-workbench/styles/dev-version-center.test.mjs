import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { readDevWorkbenchPageSource } from '../../../scripts/test/pageSources.mjs'

const css = readFileSync(
  new URL('./dev-version-center.css', import.meta.url),
  'utf8'
)
const component = readFileSync(
  new URL('../components/DevTimingBars.jsx', import.meta.url),
  'utf8'
)
const timestampComponent = readFileSync(
  new URL('../components/DevTimestamp.jsx', import.meta.url),
  'utf8'
)
const versionPage = readDevWorkbenchPageSource('DevVersionCenterPage.jsx')
const overview = readFileSync(new URL('../pages/delivery/version/VersionOverview.jsx', import.meta.url), 'utf8')

test('version center keeps strict quality evidence as a compact timestamped summary', () => {
  assert.match(versionPage, /本地严格诊断/u)
  assert.match(versionPage, /formatQualityGateDuration/u)
  assert.match(versionPage, /value=\{strictProof[?][.]receipt[?][.]finishedAt\}/u)
  assert.doesNotMatch(
    versionPage,
    /qualityGateSummary[\s\S]{0,80}(?:stageTimings|complexity|categories)/u
  )
  assert.match(css, /[.]erp-dev-version-quality-gate-summary/u)
  assert.match(
    versionPage,
    /erp-dev-version-next[\s\S]*erp-dev-version-quality-gate-summary/u
  )
})

test('release keeps the Git index lock diagram readable on its guide page', () => {
  assert.match(versionPage, /erp-dev-version-guide-lock-flow/u)
  assert.match(css, /[.]erp-dev-version-guide-lock-flow/u)
  assert.match(
    css,
    /[.]erp-dev-version-guide-body > section \{[\s\S]*?min-width:\s*0/u
  )
  assert.match(
    css,
    /[.]erp-dev-version-guide-lock-flow [.]erp-markdown-mermaid,[\s\S]*?[.]erp-dev-version-guide-lock-flow [.]erp-markdown-mermaid__viewport \{[\s\S]*?width:\s*100%;[\s\S]*?max-width:\s*100%/u
  )
})

test('only project operation timing remains in the workbench', () => {
  assert.match(timestampComponent, /normalizeDevTimestamp/u)
  assert.doesNotMatch(versionPage, /DevPipelineTimingPanel|发布与部署耗时/u)
  assert.match(component, /export function DevTimingBars/u)
  assert.match(component, /showTimeRange/u)
  assert.doesNotMatch(css, /[.]erp-dev-pipeline-timing__/u)
  assert.match(css, /[.]erp-dev-timing-bars__meta/u)
})

test('version rows keep retention decisions without scattered GitLab links', () => {
  assert.match(versionPage, /保留与可用性说明/u)
  assert.doesNotMatch(versionPage, /href=\{record.url\} target="_blank"/u)
  assert.match(versionPage, /dataIndex: 'gitSha'[\s\S]*shortGitSha\(value\)[\s\S]*detailValue: \(record\) => record.gitSha/u)
})

test('version center exposes source-backed decision timestamps at every operation level', () => {
  assert.match(versionPage, /erp-dev-quality-gate-finished-at/u)
  assert.match(
    versionPage,
    /value=\{strictProof[?][.]receipt[?][.]finishedAt\}/u
  )
  assert.match(overview, /const latest = versionsUnavailable \? null : versions\[0\]/u)
  assert.match(overview, /<DevTimestamp\s+value=\{latest\?\.publishedAt\}[^>]*missing="发布时间未证明"[^>]*className="erp-dev-latest-version-published-at"/u)
  assert.match(versionPage, /operationDetail[.]updatedAt/u)
  assert.match(versionPage, /erp-dev-operation-history-time/u)
  assert.match(versionPage, /erp-dev-operation-detail-time/u)
  assert.match(versionPage, /erp-dev-operation-event-time/u)
  assert.match(versionPage, /operationUpdateAction/u)
})

test('timing labels keep Chinese-first trace titles', () => {
  assert.match(component, /presentStage\(stage[.]name \|\| stage[.]label\)/u)
  assert.match(component, /stagePresentation[.]title/u)
  assert.match(component, /所属任务：\$\{groupPresentation[.]title\}/u)
  assert.match(
    versionPage,
    /presentStage=\{deliveryOperationMessagePresentation\}/u
  )
})

test('version decisions and target evidence remain source-backed', () => {
  assert.match(versionPage, /aria-label="当前发布结论与下一步"/u)
  assert.match(versionPage, /boundaries[?][.]releaseDispatchAllowed/u)
  assert.doesNotMatch(versionPage, /submitRelease|setReleaseModalOpen/u)
  assert.match(versionPage, /className="erp-dev-version-target-context">\s*<AppSelect\b[^>]*label="部署环境"[^>]*\/>\s*<SupplementalHelp\s+toolbar\s+label="数据保留方式"\s+content=\{selectedTargetDefinition\.dataBoundary\}/u)
  const statusRows = overview.match(/title: '发布状态',\s*rows: \[([\s\S]*?)\n\s*\],/u)?.[1]
  assert.ok(statusRows)
  assert.deepEqual([...statusRows.matchAll(/key: '([^']+)'/gu)].map((match) => match[1]), ['local', 'release', 'target', 'public-entry'])
  assert.match(overview, /visible\.map\(\(row\) => \(\s*<tr className="erp-dev-version-fact" data-kind=\{row\.key\}/u)
  assert.match(overview, /<th scope="row">\{row\.label\}<\/th>\s*<td>\{row\.evidence\}<\/td>\s*<td><Tag[^>]*>\{row\.status\}<\/Tag><\/td>/u)
  assert.doesNotMatch(
    versionPage,
    /erp-dev-version-target-selector__boundaries/u
  )
  assert.match(versionPage, /RETENTION_STATES\[record\.retention\?\.state\] \?\? RETENTION_STATES\.unverified/u)
  assert.match(versionPage, /制品文件已清理，版本和部署记录保留/u)
  assert.doesNotMatch(versionPage, /deliveryVersionActionKind|candidateAction/u)
  assert.match(versionPage, /检查结果与追溯/u)
  assert.match(css, /[.]erp-dev-version-workspace__evidence-note/u)
  assert.doesNotMatch(component, /展示远端流水线、制品发布和构建耗时/u)
  assert.doesNotMatch(component, /最近真实部署与传输/u)
  assert.doesNotMatch(
    component,
    /目标部署仍以“操作记录”中的独立回执为准/u
  )
  assert.doesNotMatch(component, /查看耗时详情|onOpenDetails/u)
})

test('release guide uses a standalone page without the former modal limits', () => {
  assert.match(versionPage, /发布指引/u)
  assert.match(versionPage, /<ReleaseGuide \/>/u)
  assert.match(versionPage, /<main data-workbench-area="content" data-workbench-reading="" className="erp-dev-version-guide-content" ref=\{contentRef\}>/u)
  assert.doesNotMatch(css, /erp-dev-version-guide-modal/u)
})

test('operation detail separates release artifacts from target deployment metrics', () => {
  assert.match(versionPage, /title=\{operationDetailView[.]title\}/u)
  assert.match(versionPage, /operationDetailView[.]timingLabel/u)
  assert.match(versionPage, /operationDetailView[.]scopeNote/u)
  assert.match(versionPage, /operationReleaseMetricItems/u)
  assert.match(versionPage, /operationTargetMetricItems/u)
  assert.doesNotMatch(versionPage, /制品与传输效能/u)
  assert.doesNotMatch(versionPage, />传输制品</u)
  assert.match(versionPage, /技术详情与状态事件/u)
})

test('operation history filters expose high-value dimensions', () => {
  assert.match(versionPage, /role="search"/u)
  assert.match(versionPage, /筛选发布与部署记录/u)
  assert.match(versionPage, /<FixedFilterPicker\s+label="结果"/u)
  assert.match(versionPage, /aria-controls=\{VERSION_ARTIFACTS_ID\}\s+aria-label="搜索版本或提交"/u)
  assert.match(versionPage, /id=\{VERSION_ARTIFACTS_ID\}/u)
  assert.match(versionPage, /<FixedFilterPicker\s+label="动作"\s+emptyValue=\{DEV_VERSION_CENTER_HISTORY_FILTER_ALL\}\s+emptyLabel="全部动作"/u)
  assert.match(versionPage, /<FixedFilterPicker\s+label="记录归属"\s+value=/u)
  assert.match(versionPage, /value=\{operationHistoryFilters\.target\}/u)
  assert.match(versionPage, /版本 \/ SHA \/ 操作 ID/u)
  assert.match(versionPage, /清空筛选/u)
  assert.match(versionPage, /updateOperationHistoryFilter/u)
  assert.match(versionPage, /clearOperationHistoryFilters/u)
})
