import React, { useCallback, useId, useMemo } from 'react'
import { Button, Typography } from 'antd'
import { Link } from 'react-router-dom'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import { buildProjectSkillReadingChart, PROJECT_SKILL_STEP_FIELDS, resolveProjectSkillRoute } from '../config/devProjectSkills.mjs'
import { buildDevDocsLocation, resolveDevDocsReaderHref } from '../pages/devDocsNavigation.mjs'

const { Text } = Typography

export default function DevProjectSkillsExecutionGuide({
  topic, sourcePath, route, stepId, onChange, onGraphStatus,
}) {
  const stepPanelId = useId()
  const readingChart = useMemo(() => buildProjectSkillReadingChart(topic), [topic])
  const labels = new Map(topic.nodes.map(({ id, label }) => [id, label]))
  const note = topic.nodes.find(({ id }) => id === stepId)
  const endpoint = route.path.at(-1)
  const graphStatus = useCallback((value) => onGraphStatus(sourcePath, topic, value), [onGraphStatus, sourcePath, topic])

  const activeEdges = new Set(route.edges.map(({ key }) => key))
  const select = (id) => {
    const index = route.decisions.findIndex(({ options }) => options.some((option) => option.key === id))
    if (index < 0) {
      onChange({ step: id })
      return
    }
    // 改选较早的分支时，丢弃后续条件，直连步骤仍由同一份路线定义解析。
    const next = resolveProjectSkillRoute(topic, [...route.choices.slice(0, index), id])
    onChange({ choices: next.choices, step: next.path.at(-1) })
  }
  const revisit = () => {
    const beforeReturn = route.path.slice(0, route.path.indexOf(endpoint))
    onChange({
      choices: route.decisions.filter(({ node, selected }) => selected && beforeReturn.includes(node)).map(({ selected }) => selected),
      step: endpoint,
    })
  }
  const resolveLinkHref = (href) => resolveDevDocsReaderHref(href, sourcePath)
  const branches = new Set(route.decisions.map(({ node }) => node))
  const returning = route.outcome === 'return' && stepId === endpoint
  const hint = returning ? '返回复核' : topic.stopIds.includes(stepId) ? '停止点' : null
  return (
    <SplitLayout
      className="erp-dev-skills__reader"
      resizable
      resizeRight
      label="调整执行步骤详情宽度"
      controls={stepPanelId}
      storageKey="plush_dev_skill_step_width"
      initial={(width) => Math.min(360, Math.max(280, width * 0.24))}
      min={240}
      max={560}
      minOther={520}
      stackAt={800}
    >
      <section className="erp-dev-skills__flow-chart" aria-label="执行流程">
        <DiagramViewer
          chart={readingChart}
          label="Skill 执行流程"
          heading={(
            <div className="erp-dev-skills__legend">
              <span data-wire="condition">条件分支</span>
              {readingChart.includes('diagramReturnWire') ? <span data-wire="return">回接复核</span> : null}
              {route.choices.length ? (
                <Button size="small" type="link" onClick={() => onChange({ choices: [], step: topic.entry })}>清除选择</Button>
              ) : null}
            </div>
          )}
          flowchartHtmlLabels={false}
          showSourceOnError={false}
          nativeSize
          preserveReadingZoom
          interactiveNodes={topic.nodes.map((node) => ({
            ...node,
            data: {
              'skill-route': route.path.includes(node.id) ? 'active' : 'alternative',
              'skill-route-end': node.id === endpoint ? route.outcome : undefined,
            },
          }))}
          interactiveEdges={topic.edges.map((edge) => ({
            ...edge,
            ...(edge.condition && branches.has(edge.from) ? {
              label: edge.condition,
              description: `转到「${labels.get(edge.to)}」`,
              selectId: edge.key,
            } : {}),
            data: { 'skill-route': activeEdges.has(edge.key) ? 'active' : 'alternative' },
          }))}
          selectedNodeId={note.id}
          onNodeSelect={select}
          onStatusChange={graphStatus}
        />
      </section>
      <section id={stepPanelId} className="erp-dev-skills__step" aria-label="执行步骤详情" aria-live="polite">
        <div className="erp-dev-skills__section-head">
          <h3>{note.label}</h3>
          {hint ? <Text type="warning">{hint}</Text> : null}
          {returning ? <Button size="small" onClick={revisit}>重新判断</Button> : null}
          <Link to={buildDevDocsLocation({ path: sourcePath, headingId: note.headingId })}>原文依据</Link>
        </div>
        <dl>
          {PROJECT_SKILL_STEP_FIELDS.map((field) => (
            <div key={field.key} className="erp-dev-skills__step-field" data-step-field={field.key}>
              <dt>{field.label}</dt>
              <dd><WorkbenchMarkdown source={note[field.key]} resolveLinkHref={resolveLinkHref} /></dd>
            </div>
          ))}
        </dl>
      </section>
    </SplitLayout>
  )
}
