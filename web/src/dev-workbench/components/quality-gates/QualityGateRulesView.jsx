import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import { Link } from 'react-router-dom'
import Table from '@/common/components/table/AppTable'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DevTaskNav from '../DevTaskNav.jsx'
import { DevDocumentReferenceLink } from '../DevReadingNavigation.jsx'
import { WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import {
  QUALITY_GATE_FLOWS,
  QUALITY_GATE_HOOK_GROUPS,
  QUALITY_GATE_HOOK_FILES,
  QUALITY_GATE_RULE_VIEWS,
} from '../../config/devQualityGateGuide.mjs'
import { CI_WORKFLOW_SECTIONS } from '../../config/devCiWorkflow.mjs'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import '../../styles/dev-quality-guide.css'

const { Text, Paragraph } = Typography
const DEFAULT_HOOK = 'scripts/git-hooks/pre-commit.sh'
const GUIDE_ONLY_VIEWS = QUALITY_GATE_RULE_VIEWS.filter(({ value }) => value !== 'catalog')

function FlowReader({ flowKey, selectedNode, onFlow, onNode }) {
  const flow = QUALITY_GATE_FLOWS[flowKey]
  const nodeId = Object.hasOwn(flow.nodes, selectedNode)
    ? selectedNode
    : flow.default
  const node = flow.nodes[nodeId]
  const charts = flow.charts || [{ label: flow.title, chart: flow.chart }]
  const interactiveNodes = useMemo(
    () =>
      Object.entries(flow.nodes).map(([id, item]) => ({
        id,
        label: item.label,
        description: `触发：${item.trigger} 结果：${item.result} 失败处理：${item.failure}`,
      })),
    [flow]
  )
  return (
    <div>
      <DevTaskNav
        compact
        ariaLabel="门禁流程专题"
        items={Object.entries(QUALITY_GATE_FLOWS).map(([value, item]) => ({
          value,
          label: item.label,
        }))}
        value={flowKey}
        onChange={onFlow}
        idPrefix="quality-flow-topic"
      />
      <div
        role="tabpanel"
        id={`quality-flow-topic-panel-${flowKey}`}
        aria-labelledby={`quality-flow-topic-tab-${flowKey}`}
      >
        <WorkbenchSection
          title={flow.title}
          description={flow.description}
          flat
        >
          {charts.map(({ label, chart }) => (
            <div key={label} className="erp-dev-quality-guide__diagram">
              {charts.length > 1 ? <Text type="secondary">{label}</Text> : null}
              <DiagramViewer
                chart={chart}
                label={label}
                flowchartHtmlLabels={false}
                showSourceOnError={false}
                interactiveNodes={interactiveNodes}
                selectedNodeId={nodeId}
                onNodeSelect={onNode}
              />
            </div>
          ))}
          <section
            className="erp-dev-quality-guide__detail"
            aria-label="门禁节点说明"
            aria-live="polite"
          >
            <div className="erp-dev-quality-guide__detail-heading">
              <Text strong>{node.label}</Text>
              {node.more ? (
                <Button type="link" onClick={() => onFlow(node.more)}>
                  深入查看此流程
                </Button>
              ) : null}
            </div>
            <dl className="erp-dev-quality-guide__fields">
              <div>
                <dt>什么时候运行 / 输入</dt>
                <dd>{node.trigger}</dd>
              </div>
              <div>
                <dt>检查什么</dt>
                <dd>
                  <ul>
                    {node.checks.map((check) => (
                      <li key={check}>{check}</li>
                    ))}
                  </ul>
                </dd>
              </div>
              <div>
                <dt>结果与失败处理</dt>
                <dd>
                  {node.result}
                  <Paragraph type="secondary">{node.failure}</Paragraph>
                </dd>
              </div>
            </dl>
            <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation(flow.document)}>{flow.document.label}</Link>
          </section>
        </WorkbenchSection>
      </div>
    </div>
  )
}

function HookIndex({ selectedFile, onFile, onFlow }) {
  const entry = QUALITY_GATE_HOOK_FILES[selectedFile]
  const renderFile = (file) => (
    <Button
      type="link"
      data-quality-hook-file={file}
      aria-pressed={selectedFile === file}
      onClick={() => onFile(file)}
    >
      {QUALITY_GATE_HOOK_FILES[file].label}
    </Button>
  )
  const helpers = Object.keys(QUALITY_GATE_HOOK_FILES).filter(
    (file) =>
      !QUALITY_GATE_HOOK_GROUPS.some((hook) => hook.files.includes(file))
  )
  return (
    <WorkbenchSection
      title="Hook 入口与调用关系"
      description="先核对 Git 何时触发和检查什么，再进入对应流程。启用状态和检查结果以实际回执为准。"
      flat
    >
      <Table
        rowKey="name"
        size="small"
        pagination={false}
        dataSource={QUALITY_GATE_HOOK_GROUPS}
        scroll={{ x: 850 }}
        columns={[
          {
            title: 'Hook / 触发时机',
            key: 'name',
            width: 150,
            render: (_, row) => (
              <>
                <Text strong>{row.name}</Text>
                <div>{row.when}</div>
              </>
            ),
          },
          {
            title: '入口与检查',
            key: 'files',
            width: 300,
            render: (_, row) => (
              <div className="erp-dev-quality-guide__file-chain">
                {renderFile(row.files[0])}
                <Text type="secondary">↓ 调用</Text>
                {renderFile(row.files[1])}
              </div>
            ),
          },
          {
            title: '检查对象与目的',
            key: 'purpose',
            render: (_, row) => (
              <>
                {row.purpose}
                <div>
                  <Text type="secondary">输入：{row.input}</Text>
                </div>
              </>
            ),
          },
          {
            title: '流程',
            key: 'flow',
            width: 120,
            render: (_, row) => (
              <Button type="link" onClick={() => onFlow(row.files[1])}>
                {row.action}
              </Button>
            ),
          },
        ]}
      />
      <section
        className="erp-dev-quality-guide__detail"
        aria-label="Hook 检查说明"
        aria-live="polite"
      >
        <div className="erp-dev-quality-guide__detail-heading">
          <Text strong>{entry.label}</Text>
          {entry.flow ? (
            <Button onClick={() => onFlow(selectedFile)}>进入对应流程</Button>
          ) : null}
        </div>
        <Paragraph>{entry.purpose}</Paragraph>
        <dl className="erp-dev-quality-guide__fields">
          <div>
            <dt>输入与职责</dt>
            <dd>
              {entry.input}
              <Paragraph type="secondary">{entry.kind}</Paragraph>
            </dd>
          </div>
          <div>
            <dt>关键动作</dt>
            <dd>
              <ol>
                {entry.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </dd>
          </div>
          <div>
            <dt>阻断与恢复</dt>
            <dd>{entry.failure}</dd>
          </div>
        </dl>
        <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'scripts/README.md', headingId: 'hook-对应关系' })}>
          查看 Git Hook 规则
        </Link>
      </section>
      <section
        className="erp-dev-reading-section"
        open={helpers.includes(selectedFile) || undefined}
      >
        <h3>提交和推送准备</h3>
        <Table
          rowKey="file"
          size="small"
          pagination={false}
          dataSource={helpers.map((file) => ({
            file,
            ...QUALITY_GATE_HOOK_FILES[file],
          }))}
          columns={[
            { title: '事项', dataIndex: 'file', render: renderFile },
            { title: '职责', dataIndex: 'purpose' },
          ]}
        />
      </section>
    </WorkbenchSection>
  )
}

export default function QualityGateRulesView({
  active,
  guide = 'catalog',
  onGuide,
  sectionOnly = false,
  tools,
  children,
}) {
  const [selectedFile, setSelectedFile] = useState(DEFAULT_HOOK)
  const [flowKey, setFlowKey] = useState('overview')
  const [nodes, setNodes] = useState({})
  const [returnToHook, setReturnToHook] = useState(false)
  const root = useRef(null)
  const hookToFocus = useRef('')
  useLayoutEffect(() => {
    if (guide !== 'hooks' || !hookToFocus.current) return
    root.current?.querySelector(`[data-quality-hook-file="${hookToFocus.current}"]`)?.focus()
    hookToFocus.current = ''
  }, [guide])
  const selectFlow = (key) => {
    setFlowKey(key)
  }
  const openHookFlow = (file) => {
    const entry = QUALITY_GATE_HOOK_FILES[file]
    setSelectedFile(file)
    setFlowKey(entry.flow)
    setNodes((current) => ({ ...current, [entry.flow]: entry.node }))
    setReturnToHook(true)
    onGuide('flows')
  }
  const selectGuide = (value) => {
    if (returnToHook && value === 'hooks') hookToFocus.current = selectedFile
    onGuide(value)
    setReturnToHook(false)
  }
  const coverage = CI_WORKFLOW_SECTIONS.find(
    (section) => section.key === 'coverage'
  )
  return (
    <div ref={root} hidden={!active} className="erp-dev-quality-guide">
      <WorkbenchToolbar surface tools={tools}>
        <DevTaskNav
          compact
          ariaLabel="门禁规则内容"
          items={sectionOnly ? GUIDE_ONLY_VIEWS : QUALITY_GATE_RULE_VIEWS}
          value={guide}
          onChange={selectGuide}
          idPrefix="quality-rules"
        />
      </WorkbenchToolbar>
      <WorkbenchSurface
        role="tabpanel"
        id={`quality-rules-panel-${guide}`}
        aria-labelledby={`quality-rules-tab-${guide}`}
      >
        <div hidden={guide !== 'catalog'}>{children}</div>
        {guide === 'hooks' ? (
          <HookIndex
            selectedFile={selectedFile}
            onFile={setSelectedFile}
            onFlow={openHookFlow}
          />
        ) : null}
        {guide === 'flows' ? (
          <>
            <FlowReader
              flowKey={flowKey}
              selectedNode={nodes[flowKey]}
              onFlow={selectFlow}
              onNode={(id) =>
                setNodes((current) => ({ ...current, [flowKey]: id }))
              }
            />
            <section className="erp-dev-reading-section">
              <h3>提交前与完整 CI 覆盖对照</h3>
              <Table
                rowKey={(row) => row[0]}
                size="small"
                pagination={false}
                dataSource={coverage.table.rows}
                columns={coverage.table.headers.map((title, index) => ({
                  title,
                  key: title,
                  render: (_, row) => row[index],
                }))}
                scroll={{ x: 800 }}
              />
              <Text type="secondary">{coverage.description}</Text>
            </section>
          </>
        ) : null}
        {guide === 'review' ? (
          <WorkbenchSection flat title="证据与结论">
            <ul>
              <li>按改动和风险选择检查。核对受影响的合同、异常恢复和浏览器行为。</li>
              <li>核对证据对应的版本、执行范围和环境。失败、未执行、缺证或意外跳过都要保留。</li>
              <li>本地结论以本次检查回执为据。服务器 CI 对照精确提交，交付另查目标读回与验收签收。</li>
            </ul>
            <Space wrap>
              <DevDocumentReferenceLink path="docs/engineering/testing/自动化测试策略.md" headingId="验证层级-t0-t8" fromLabel="证据与结论">自动化测试策略</DevDocumentReferenceLink>
              <DevDocumentReferenceLink path="scripts/qa/README.md" headingId="门禁选择与完整检查" fromLabel="证据与结论">门禁选择与完整检查</DevDocumentReferenceLink>
              <DevDocumentReferenceLink path="docs/engineering/发布门禁.md" headingId="分层门禁" fromLabel="证据与结论">发布门禁</DevDocumentReferenceLink>
            </Space>
          </WorkbenchSection>
        ) : null}
      </WorkbenchSurface>
    </div>
  )
}
