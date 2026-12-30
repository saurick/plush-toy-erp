import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button } from 'antd'
import {
  ArrowRightOutlined,
  ApartmentOutlined,
  BookOutlined,
  FileTextOutlined,
  HistoryOutlined,
  LinkOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  RightOutlined,
  StopOutlined,
} from '@ant-design/icons'
import documents from 'virtual:plush-workbench-documents'
import DevProjectSkillsState from './DevProjectSkillsState.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { buildDevDocsItems } from '../config/devDocs.mjs'
import {
  buildProjectRules,
  filterProjectRules,
  projectRuleSkillLocation,
  ruleColumns,
} from '../config/devProjectSkillsRules.mjs'
import { DEV_DATABASE_MIGRATION_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'
import { createDevDatabaseMigrationClient } from '../config/devDatabaseMigration.mjs'
import { loadDevSummarySnapshot } from '../config/devSummarySnapshot.mjs'
import { DATABASE_MIGRATION_SNAPSHOT_KEY, StatusTag } from '../pages/delivery/migration/shared.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import { DevPageRefresh } from './DevPageHeader.jsx'
import { DevDocumentReferenceLink, DevReferenceLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import '../styles/dev-project-skills-rules.css'

const documentPath = 'AGENTS.md'
const ruleDocument = buildDevDocsItems(documents).find(({ path }) => path === documentPath)
const icons = { routine: CheckCircleOutlined, review: ExclamationCircleOutlined, stop: StopOutlined }
const options = [
  { value: '', label: '全部' },
  { value: 'collaboration', label: '开发协作' },
  { value: 'implementation', label: '业务实现' },
  { value: 'delivery', label: '验证与交付' },
]

function ColumnTitle({ column }) {
  const Icon = icons[column.key]
  return (
    <span className="erp-project-rules__key" data-kind={column.key}>
      <Icon aria-hidden />
      {column.label}
    </span>
  )
}

function Destination({ row }) {
  const { label, to, purpose } = row.destination
  return (
    <span className="erp-project-rules__destination">
      <span>{purpose}</span>
      <DevReferenceLink buttonType="default" to={to}>
        {label}
      </DevReferenceLink>
    </span>
  )
}

function Relation({ icon: Icon, label, children }) {
  return (
    <li>
      <span className="erp-project-rules__node">
        <Icon aria-hidden />
      </span>
      <span className="erp-project-rules__caption">{label}</span>
      <div>{children}</div>
    </li>
  )
}

function MigrationReceipt() {
  const [record, setRecord] = useState()
  useEffect(() => {
    let current = true
    loadDevSummarySnapshot(DATABASE_MIGRATION_SNAPSHOT_KEY, () => createDevDatabaseMigrationClient().summary())
      .then(({ summary }) => {
        if (current) setRecord(summary.operations.find((item) => item.kind === 'migration') || null)
      })
      .catch(() => {
        if (current) setRecord(false)
      })
    return () => {
      current = false
    }
  }, [])
  return (
    <div className="erp-project-rules__receipt">
      <span>最近一次开发库升级</span>
      {record ? (
        <>
          <StatusTag status={record.status} issues={record.issues} />
          <DevTimestamp value={record.updatedAt} />
          <DevReferenceLink
            buttonType="default"
            to={`${DEV_DATABASE_MIGRATION_ROUTE}?view=history&operation=${record.id}`}
          >
            查看回执
          </DevReferenceLink>
          <div className="erp-project-rules__receipt-message">{record.message}</div>
        </>
      ) : (
        <span>
          {record === undefined ? '正在读取记录…' : record === null ? '暂无升级记录' : '升级记录暂时无法读取'}
        </span>
      )}
    </div>
  )
}

function RuleDetails({ row }) {
  const { skill, topic, node, branches, sources } = row
  const missing = row.cells.filter((cell) => cell?.missing)
  const flow = projectRuleSkillLocation(row)
  const headings = [...new Map(sources.map((source) => [source.id, source.heading]))]
  return (
    <div className="erp-project-rules__detail">
      <h3>{row.label}</h3>
      {row.issue && (
        <Alert
          type="warning"
          showIcon
          message="关联依据需核对"
          description={
            missing.length
              ? `请核对 AGENTS.md 中的${[...new Set(missing.map((cell) => cell.heading))].join('、')}。`
              : row.mismatch
                ? '迁移风险分支与项目约定未能对应，请核对原文。'
                : '未读到可用的 Skill 流程，请核对专题和节点。'
          }
        />
      )}
      <nav aria-label="规则关联图">
        <ol className="erp-project-rules__relations">
          <Relation icon={FileTextOutlined} label="项目规则">
            <DevDocumentReferenceLink className="erp-dev-reading-link" path={documentPath}>
              AGENTS.md
            </DevDocumentReferenceLink>
            {headings.map(([id, title]) => (
              <DevDocumentReferenceLink
                key={id}
                className="erp-dev-reading-link"
                path={documentPath}
                headingId={id}
              >
                {title}
              </DevDocumentReferenceLink>
            ))}
          </Relation>
          <Relation icon={BookOutlined} label="关联 Skill">
            <span>{skill?.title || '需核对'}</span>
            {skill && (
              <DevDocumentReferenceLink path={skill.sourcePath} className="erp-project-rules__identifier">
                ${skill.name}
              </DevDocumentReferenceLink>
            )}
          </Relation>
          <Relation icon={ApartmentOutlined} label="执行流程">
            {flow ? (
              <span>{topic.title} · {node.label}</span>
            ) : (
              <span className="erp-project-rules__missing">流程需核对</span>
            )}
          </Relation>
          <Relation icon={LinkOutlined} label="执行入口">
            <Destination row={row} />
            {row.references.map(([label, to]) => (
              <DevReferenceLink className="erp-dev-reading-link" key={to} to={to}>
                {label}
              </DevReferenceLink>
            ))}
          </Relation>
          <Relation icon={HistoryOutlined} label="操作回执">
            {row.id === 'migration' ? (
              <MigrationReceipt />
            ) : (
              <span className="erp-project-rules__blank">未关联单次回执</span>
            )}
          </Relation>
        </ol>
      </nav>
      {flow && (
        <section aria-label="关联流程">
          <div className="erp-project-rules__heading">
            <h4>条件与去向</h4>
            <DevReferenceLink buttonType="default" to={flow}>
              查看完整流程
            </DevReferenceLink>
          </div>
          <div className="erp-project-rules__decision">{node.label}</div>
          <ul className="erp-project-rules__branches">
            {branches.map(({ condition, target, stop }) => (
              <li key={target.id + condition} data-stop={stop}>
                <span>{condition || '继续'}</span>
                <ArrowRightOutlined aria-hidden />
                <DevReferenceLink className="erp-dev-reading-link" to={projectRuleSkillLocation(row, target.id)}>
                  {target.label}
                </DevReferenceLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      {flow && (
        <section className="erp-project-rules__check">
          <h4>完成标准</h4>
          <WorkbenchMarkdown
            source={node.completion}
            resolveLinkHref={(href) => resolveDevDocsReaderHref(href, skill.sourcePath)}
          />
        </section>
      )}
      <section aria-label="项目规则原文">
        <h4>规则原文</h4>
        {sources.map(({ line, heading, text, id }) => (
          <div className="erp-project-rules__passage" key={line}>
            <DevDocumentReferenceLink className="erp-dev-reading-link" path={documentPath} headingId={id}>
              {heading} · 第 {line} 行
            </DevDocumentReferenceLink>
            <WorkbenchMarkdown
              source={text}
              resolveLinkHref={(href) => resolveDevDocsReaderHref(href, documentPath)}
            />
          </div>
        ))}
      </section>
    </div>
  )
}

export default function DevProjectRules({ params, updateQuery, skills, loading, reload, onReload, health }) {
  const [ruleSource, setDocument] = useState(null)
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  const rememberRow = useCallback(
    (row) => {
      if (row) remember(row)
    },
    [remember]
  )
  useEffect(() => {
    let current = true
    Promise.resolve()
      .then(() => ruleDocument.loadSource())
      .then((source) => {
        if (current) setDocument({ reload, source: typeof source === 'string' ? source : '' })
      })
      .catch(() => {
        if (current) setDocument({ reload, source: '' })
      })
    return () => {
      current = false
    }
  }, [reload])
  const source = ruleSource?.reload === reload ? ruleSource.source : null
  const rows = useMemo(() => (source ? buildProjectRules(source, skills || []) : []), [source, skills])
  if (source === null || loading) {
    return <DevProjectSkillsState title="正在核对项目规则" />
  }
  if (!source) {
    return <DevProjectSkillsState title="项目规则原文暂时无法读取" onReload={onReload} />
  }
  const issues = rows.filter((row) => row.issue).length
  const filter = params.get('kind') || ''
  const keyword = params.get('q') || ''
  const visible = filterProjectRules(rows, filter, keyword)
  const selected = visible.find(({ id }) => id === params.get('rule'))
  const reset = () => updateQuery({}, ['q', 'kind', 'rule'])
  return (
    <>
      <DevPageRefresh label="重新读取项目规则" onClick={onReload} />
      <WorkbenchSection
        separate
        actions={health}
        aria-label="操作边界"
        description={
          <span role="status">
            {visible.length === rows.length ? rows.length : `${visible.length} / ${rows.length}`} 个场景
          </span>
        }
        className="erp-project-rules"
        tools={
          <>
            <FilterChipGroup
              aria-label="按工程场景筛选"
              options={
                issues || filter === 'issues'
                  ? [...options, { value: 'issues', label: `需核对 ${issues}` }]
                  : options
              }
              value={filter}
              onChange={(kind) => updateQuery({ kind }, ['rule'])}
            />
            <SearchInput
              className="erp-project-rules__search"
              aria-label="搜索项目规则"
              placeholder="搜索场景或规则"
              allowClear
              searchHint="搜索场景、规则原文、Skill 或入口"
              value={keyword}
              onFilter={(q) => updateQuery({ q }, ['rule'])}
            />
          </>
        }
        footer={
          <div className="erp-project-rules__foot">
            <span>点行查看关联图，在侧栏打开 Skill 流程和对应入口。横线表示未单列条件，不代表授权。</span>
            <DevDocumentReferenceLink className="erp-dev-reading-link" path={documentPath}>
              查看全部项目约定
            </DevDocumentReferenceLink>
          </div>
        }
      >
        {!skills && <Alert type="warning" showIcon message="项目 Skill 暂时无法读取，关联流程需重新核对" />}
        {params.has('rule') && !selected && (
          <Alert type="warning" message="未找到所选场景" action={<Button onClick={reset}>返回全部</Button>} />
        )}
        {visible.length ? (
          <AppReadTable aria-label="项目规则对照" className="erp-project-rules__table">
            <colgroup>
              <col className="erp-project-rules__scene" />
              <col span={3} />
              <col className="erp-project-rules__skill" />
              <col className="erp-project-rules__entry" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">场景</th>
                {ruleColumns.map((column) => (
                  <th scope="col" key={column.key}>
                    <ColumnTitle column={column} />
                  </th>
                ))}
                <th scope="col">关联 Skill</th>
                <th scope="col">执行入口</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={row.id}
                  ref={row === selected ? rememberRow : undefined}
                  aria-current={row === selected || undefined}
                  aria-expanded={row === selected}
                  {...recordRowAction(() => updateQuery({ rule: row.id }), { title: '查看规则依据和流程' })}
                >
                  <th scope="row">
                    <span>
                      {row.label}
                      {row.issue && <small>需核对</small>}
                    </span>
                    <RightOutlined aria-hidden />
                  </th>
                  {ruleColumns.map((column, index) => (
                    <td key={column.key} data-kind={column.key}>
                      <ColumnTitle column={column} />
                      {row.cells[index]?.label || <span className="erp-project-rules__blank">—</span>}
                    </td>
                  ))}
                  <td>
                    <span className="erp-project-rules__key">
                      <BookOutlined aria-hidden />
                      关联 Skill
                    </span>
                    {row.skill?.title || '需核对'}
                  </td>
                  <td>
                    <span className="erp-project-rules__key">
                      <LinkOutlined aria-hidden />
                      执行入口
                    </span>
                    {row.destination.label}
                  </td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        ) : (
          <Empty description="没有匹配的项目规则">
            <Button onClick={reset}>清除筛选</Button>
          </Empty>
        )}
      </WorkbenchSection>
      <AppPanel
        title="规则依据"
        closable={{ placement: 'end', 'aria-label': '关闭规则依据' }}
        sidePanel={{ purpose: 'project-rule', minOther: 780 }}
        open={Boolean(selected)}
        onClose={() => {
          close()
          updateQuery({ rule: '' })
        }}
        afterOpenChange={afterOpenChange}
        destroyOnHidden
      >
        {selected && <RuleDetails row={selected} />}
      </AppPanel>
    </>
  )
}
