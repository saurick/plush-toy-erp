import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Space, Typography } from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Table from '@/common/components/table/AppTable'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DevTaskNav from '../DevTaskNav.jsx'
import { DevReferenceLink, DevDocumentReferenceLink } from '../DevReadingNavigation.jsx'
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
const hookRows = QUALITY_GATE_HOOK_GROUPS.flatMap((hook) => hook.files.map((file, index) => ({
  file, hook, stage: index ? '检查' : '入口', ...QUALITY_GATE_HOOK_FILES[file],
})))
const preparationRows = Object.entries(QUALITY_GATE_HOOK_FILES)
  .filter(([file]) => !hookRows.some((row) => row.file === file))
  .map(([file, entry]) => ({ file, ...entry }))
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
        boxed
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
                <ToolbarButton onClick={() => onFlow(node.more)}>
                  深入查看此流程
                </ToolbarButton>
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
            <DevReferenceLink to={buildDevDocsLocation(flow.document)}>{flow.document.label}</DevReferenceLink>
          </section>
        </WorkbenchSection>
      </div>
    </div>
  )
}

function HookIndex({ selectedFile, onFile, onFlow }) {
  const entry = QUALITY_GATE_HOOK_FILES[selectedFile]
  const onRow = ({ file }) => ({
    ...recordRowAction(() => onFile(file)),
    'data-quality-hook-file': file,
    'aria-expanded': selectedFile === file,
  })
  return (
    <WorkbenchSection
      title="Hook 入口与调用关系"
      description="先核对 Git 何时触发和检查什么，再进入对应流程。启用状态和检查结果以实际回执为准。"
      flat
    >
      <Table
        aria-label="Hook 入口与调用关系"
        rowKey="file"
        onRow={onRow}
        size="small"
        pagination={false}
        dataSource={hookRows}
        scroll={{ x: 720 }}
        columns={[
          { title: 'Hook / 触发时机', key: 'hook', width: 180, render: (_, { hook }) => <><Text strong>{hook.name}</Text><div>{hook.when}</div></> },
          { title: '环节', dataIndex: 'stage', width: 72 },
          { title: '事项', dataIndex: 'label', width: 160 },
          { title: '检查对象与目的', key: 'purpose', render: (_, { hook, purpose }) => <>{purpose}<div><Text type="secondary">输入：{hook.input}</Text></div></> },
        ]}
      />
      <section className="erp-dev-reading-section">
        <h3>提交和推送准备</h3>
        <Table
          aria-label="提交和推送准备"
          rowKey="file"
          onRow={onRow}
          size="small"
          pagination={false}
          dataSource={preparationRows}
          columns={[
            { title: '事项', dataIndex: 'label' },
            { title: '职责', dataIndex: 'purpose' },
          ]}
        />
      </section>
      <AppPanel
        key={selectedFile}
        title={entry?.label || 'Hook 检查说明'}
        open={Boolean(entry)}
        onClose={() => onFile(null)}
        destroyOnHidden
        width={620}
        extra={entry?.flow && <ToolbarButton onClick={() => onFlow(selectedFile)}>进入对应流程</ToolbarButton>}
      >
        {entry && (
          <>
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
            <DevReferenceLink buttonType="default" to={buildDevDocsLocation({ path: 'scripts/README.md', headingId: 'hook-对应关系' })}>
              查看 Git Hook 规则
            </DevReferenceLink>
          </>
        )}
      </AppPanel>
    </WorkbenchSection>
  )
}

export default function QualityGateRulesView({
  active,
  guide = 'catalog',
  onGuide,
  sectionOnly = false,
  filters,
  tools,
  children,
}) {
  const [selectedFile, setSelectedFile] = useState(null)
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
    setSelectedFile(null)
    onGuide(value)
    setReturnToHook(false)
  }
  const coverage = CI_WORKFLOW_SECTIONS.find(
    (section) => section.key === 'coverage'
  )
  return (
    <div ref={root} hidden={!active} className="erp-dev-quality-guide">
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar tools={tools}>
          <DevTaskNav
            boxed
            ariaLabel="门禁规则内容"
            items={sectionOnly ? GUIDE_ONLY_VIEWS : QUALITY_GATE_RULE_VIEWS}
            value={guide}
            onChange={selectGuide}
            idPrefix="quality-rules"
          />
        </WorkbenchToolbar>
        {guide === 'catalog' && filters}
      </WorkbenchSurface>
      <WorkbenchSurface
        role="tabpanel"
        id={`quality-rules-panel-${guide}`}
        aria-labelledby={`quality-rules-tab-${guide}`}
      >
        {guide === 'catalog' && children}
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
            <section className="erp-dev-reading-section erp-workbench-stack">
              <h3>提交前与完整 CI 覆盖对照</h3>
              <Table
                aria-label="提交前与完整 CI 覆盖对照"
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
            <nav aria-label="执行流程参考文档">
              <Space wrap>
                <DevDocumentReferenceLink className="erp-dev-reading-link" path="docs/engineering/testing/自动化测试策略.md" headingId="验证层级-t0-t8" fromLabel="执行流程">自动化测试策略</DevDocumentReferenceLink>
                <DevDocumentReferenceLink className="erp-dev-reading-link" path="scripts/qa/README.md" headingId="门禁选择与完整检查" fromLabel="执行流程">门禁选择与完整检查</DevDocumentReferenceLink>
                <DevDocumentReferenceLink className="erp-dev-reading-link" path="docs/engineering/发布门禁.md" headingId="分层门禁" fromLabel="执行流程">发布门禁</DevDocumentReferenceLink>
              </Space>
            </nav>
          </>
        ) : null}
      </WorkbenchSurface>
    </div>
  )
}
