import React from 'react'
import { Alert, Tag, Typography } from 'antd'
import { EvidenceButton } from './DevEvidenceReader.jsx'
import Table from '@/common/components/table/AppTable'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import { CHAIN_AUDIT_STATES } from '../config/devBusinessChainAudit.mjs'
import { getRoleDisplayName } from '@/erp/utils/roleKeys.mjs'

const { Text } = Typography
const text = (value) =>
  value == null
    ? '未记录'
    : typeof value === 'object'
      ? '字段格式异常，请核对原始凭据'
      : String(value)

export function ChainAuditState({ status, label }) {
  const state = CHAIN_AUDIT_STATES[status] || CHAIN_AUDIT_STATES.not_proven
  return <Tag color={state.color}>{label || state.label}</Tag>
}

export function ChainAuditEvidenceLink({ data, file, label = '查看凭据' }) {
  const entry = data.files.find((item) => item.path === file)
  if (!entry) return <Text type="secondary">{label}（未登记证据）</Text>
  return <EvidenceButton file={entry.path} label={label} />
}

export function ChainAuditEvidenceLinks({ data, items = [] }) {
  return (
    <ul className="erp-dev-chain-audit__evidence-links">
      {items.map((item) => (
        <li key={item.path}>
          <ChainAuditEvidenceLink
            data={data}
            file={item.path}
            label={item.label}
          />
        </li>
      ))}
    </ul>
  )
}

export function ChainAuditFindings({ data }) {
  const { report } = data
  return (
    <div className="erp-dev-chain-audit__stack">
      <Alert
        type="info"
        showIcon
        message="问题与复验均以所选批次的执行证据为准"
        description="保留原始失败。后续代码变化、其他样本通过或人工判断，均不改变本批次结果。"
      />
      {(report.retests || []).map((retest) => (
        <section className="erp-dev-chain-audit__section" key={retest.id}>
          <h2>
            {retest.id} · {retest.title}{' '}
            <ChainAuditState status={retest.status} />
          </h2>
          <p>{retest.summary}</p>
          <p>原失败批次：{retest.sourceBatch}</p>
          <ChainAuditEvidenceLinks data={data} items={retest.evidence} />
        </section>
      ))}
      {report.findings.length ? (
        report.findings.map((finding) => (
          <section className="erp-dev-chain-audit__section" key={finding.id}>
            <h2>
              <Tag color={finding.priority === 'P2' ? 'gold' : 'red'}>
                {finding.priority}
              </Tag>
              {finding.id} · {finding.title} <Tag>未复验</Tag>
            </h2>
            <Text type="secondary">{finding.kind}</Text>
            <dl className="erp-dev-chain-audit__details">
              {[
                ['trigger', '触发路径'],
                ['observed', '实际结果'],
                ['impact', '影响范围'],
                ['cause', '报告定位'],
                ['recommendation', '修复与复验建议'],
              ].map(([key, label]) => (
                <React.Fragment key={key}>
                  <dt>{label}</dt>
                  <dd>{finding[key]}</dd>
                </React.Fragment>
              ))}
              {finding.requestId ? (
                <>
                  <dt>请求标识</dt>
                  <dd>
                    <code>{text(finding.requestId)}</code>
                  </dd>
                </>
              ) : null}
            </dl>
            <ChainAuditEvidenceLinks data={data} items={finding.evidence} />
          </section>
        ))
      ) : (
        <Text>本批次没有登记问题；覆盖边界以执行记录为准。</Text>
      )}
    </div>
  )
}

function ReportTable({ columns, rows, rowKey = 'name', scrollWidth = 760 }) {
  const pagination = useWorkbenchPagination(rows.length)
  if (!rows.length) return null
  return (
    <Table
      size="small"
      rowKey={rowKey}
      dataSource={rows}
      columns={columns}
      pagination={pagination}
      scroll={{ x: scrollWidth }}
    />
  )
}

export default function DevChainAuditEvidence({ data }) {
  const { report } = data
  const { metrics } = report
  const pdfFile = (name) => {
    if (data.files.some((file) => file.path === name)) return name
    const matches = data.files.filter((file) => file.path.endsWith(`/${name}`))
    return matches.length === 1 ? matches[0].path : null
  }
  const screenshotColumn = {
    title: '证据',
    key: 'evidence',
    width: 160,
    render: (_, row) =>
      row.screenshot ? (
        <ChainAuditEvidenceLink
          data={data}
          file={row.screenshot}
          label="查看截图"
        />
      ) : (
        '未记录截图'
      ),
  }
  const goRecorded = metrics.goTopLevel?.pass != null || metrics.goTopLevel?.skip != null
  const postgresRecorded = metrics.criticalPostgresRequiredFamilies != null || Boolean(metrics.criticalPostgresVerdict)
  const browserRecorded = metrics.officialBrowser?.targetPassedCount != null || metrics.officialBrowser?.targetFailedCount != null
  const missing = [
    !goRecorded && 'Go 顶层测试',
    !postgresRecorded && 'PostgreSQL 专项',
    !report.createEdit.length && '创建与编辑',
    !report.mobileActions.length && '移动协同',
    !report.pages.length && '页面补验',
    !report.pdfValidation.templates.length && 'PDF 核验',
  ].filter(Boolean)
  const sections = [
    {
      key: 'create',
      visible: Boolean(report.createEdit.length),
      label: `创建与编辑 · ${report.createEdit.length} 项`,
      children: (
        <ReportTable
          rows={report.createEdit}
          columns={[
            { title: '实际操作', dataIndex: 'name', render: text },
            {
              title: '结果',
              dataIndex: 'status',
              width: 120,
              render: (status) => <ChainAuditState status={status} />,
            },
            {
              title: '覆盖与清空读回',
              dataIndex: 'evidence',
              render: (value) => <code>{text(value)}</code>,
            },
          ]}
        />
      ),
    },
    {
      key: 'mobile',
      visible: Boolean(report.mobileActions.length),
      label: `移动协同 · ${report.mobileActions.length} 次实际交互`,
      children: (
        <ReportTable
          rows={report.mobileActions}
          rowKey={(row) => `${row.role}:${row.action}`}
          columns={[
            { title: '岗位', dataIndex: 'role', width: 140, render: text },
            { title: '办理动作', dataIndex: 'action', render: text },
            {
              title: '任务读回',
              dataIndex: 'taskStatus',
              width: 140,
              render: text,
            },
            {
              title: '结果',
              dataIndex: 'status',
              width: 100,
              render: (status) => <ChainAuditState status={status} />,
            },
            screenshotColumn,
          ]}
        />
      ),
    },
    {
      key: 'pages',
      visible: Boolean(report.pages.length || browserRecorded),
      label: `页面补验 · ${report.pages.length} 页`,
      children: (
        <>
          {browserRecorded ? (
            <Text type="secondary">原浏览器回执：{text(metrics.officialBrowser.targetPassedCount)} 通过 / {text(metrics.officialBrowser.targetFailedCount)} 失败。页面补验单独统计。</Text>
          ) : null}
          <ReportTable
            rows={report.pages}
            rowKey="key"
            columns={[
              { title: '页面', dataIndex: 'title', render: text },
              { title: '岗位', dataIndex: 'roleKey', width: 140, render: (role) => getRoleDisplayName(role, role) || '未记录' },
              {
                title: '核验结果',
                dataIndex: 'status',
                render: (status) =>
                  status === 'rendered-and-current-controls-verified'
                    ? '渲染与指定控件已核对'
                    : CHAIN_AUDIT_STATES[status]?.label || text(status),
              },
              screenshotColumn,
            ]}
          />
        </>
      ),
    },
    {
      key: 'database',
      visible: goRecorded || postgresRecorded,
      label: '数据库与自动化回执',
      children: (
        <dl className="erp-dev-chain-audit__details">
          {goRecorded ? (
            <>
              <dt>Go 顶层测试</dt>
              <dd>{text(metrics.goTopLevel.pass)} 通过 / {text(metrics.goTopLevel.skip)} 跳过</dd>
            </>
          ) : null}
          {postgresRecorded ? (
            <>
              <dt>真实 PostgreSQL</dt>
              <dd>
                {metrics.criticalPostgresRequiredFamilies != null ? `${metrics.criticalPostgresRequiredFamilies} 个必跑族 · ` : null}
                <ChainAuditState status={metrics.criticalPostgresVerdict} />
              </dd>
            </>
          ) : null}
        </dl>
      ),
    },
    {
      key: 'print',
      visible: Boolean(report.printing.templates.length || report.pdfValidation.templates.length),
      label: `打印与 PDF · ${report.printing.templates.length} 个模板`,
      children: (
        <>
          <p>
            内容完整性与排版可读性分别判断；本批次的排版问题见“问题与复验”。
          </p>
          <ReportTable
            rows={report.pdfValidation.templates}
            rowKey="file"
            columns={[
              {
                title: '打印证据',
                dataIndex: 'file',
                render: (file) => (
                  <ChainAuditEvidenceLink
                    data={data}
                    file={pdfFile(file) || file}
                    label="查看 PDF"
                  />
                ),
              },
              { title: '页数', dataIndex: 'pages', width: 90, render: text },
              {
                title: '缺失预期内容',
                dataIndex: 'missingExpectedTokens',
                render: (tokens) =>
                  Array.isArray(tokens)
                    ? tokens.length
                      ? tokens.join('、')
                      : '未检出'
                    : '未记录',
              },
              { title: '检查结果', dataIndex: 'status', render: text },
            ]}
          />
        </>
      ),
    },
  ]
  return (
    <div className="erp-dev-chain-audit__stack">
      <section className="erp-dev-reading-section">
        <h3>执行结果</h3>
        <p>{report.verdict}</p>
        <ReportTable
          rows={report.chains.flatMap((chain) => chain.steps.map((step) => ({
            ...step, chain: chain.label, id: `${chain.key}:${step.key}`,
          })))}
          rowKey="id"
          scrollWidth="100%"
          columns={[
            {
              title: '链路与环节',
              dataIndex: 'label',
              width: '36%',
              render: (label, row) => <><Text type="secondary">{row.chain}</Text><div>{label}</div></>,
            },
            { title: '实际读回', dataIndex: 'observed', render: (value) => <span className="erp-dev-chain-audit__readback">{text(value)}</span> },
            { title: '结果', dataIndex: 'status', width: 86, render: (status) => <ChainAuditState status={status} /> },
          ]}
        />
      </section>
      {missing.length ? <Text type="secondary">本批未记录：{missing.join('、')}</Text> : null}
      {sections.filter(({ visible }) => visible !== false).map(({ key, label, children }) => (
        <section key={key} className="erp-dev-reading-section">
          <h3>{label}</h3>
          {children}
        </section>
      ))}
      {report.evidence.length ? (
        <section className="erp-dev-chain-audit__section">
          <h2>主要执行回执</h2>
          <ChainAuditEvidenceLinks data={data} items={report.evidence} />
        </section>
      ) : null}
    </div>
  )
}
