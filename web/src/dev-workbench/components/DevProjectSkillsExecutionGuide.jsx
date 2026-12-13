import React, { useCallback, useState } from 'react'
import { Button, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { Markdown } from '@/common/components/markdown'
import {
  PROJECT_SKILL_STEP_FIELDS,
  projectSkillConditionLabel,
  resolveProjectSkillRoute,
} from '../config/devProjectSkills.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { WorkbenchExecutionTrack } from './WorkbenchPattern.jsx'

const { Text } = Typography

const OUTCOMES = {
  condition: '等待选择',
  stop: '停止点',
  return: '返回复核',
  end: '路线终点',
}

export default function DevProjectSkillsExecutionGuide({
  topic, sourcePath, route, stepId, fullGraph, graphError, onChange, onGraphStatus,
}) {
  const [visitedFullGraph, setVisitedFullGraph] = useState(fullGraph)
  const labels = new Map(topic.nodes.map(({ id, label }) => [id, label]))
  const note = topic.nodes.find(({ id }) => id === stepId)
  const endpoint = route.path.at(-1)
  const status = OUTCOMES[route.outcome]
  const graphStatus = useCallback((value) => onGraphStatus(sourcePath, topic, value), [onGraphStatus, sourcePath, topic])

  const choose = (option, index) => {
    const choices = [...route.choices.slice(0, index), option.key]
    const next = resolveProjectSkillRoute(topic, choices)
    onChange({ choices, step: next.path.at(-1) })
  }
  const revisit = () => {
    const beforeReturn = route.path.slice(0, route.path.indexOf(endpoint))
    onChange({
      choices: route.decisions.filter(({ node, selected }) => selected && beforeReturn.includes(node)).map(({ selected }) => selected),
      step: endpoint,
    })
  }
  const items = route.path.map((id, index) => ({
    key: String(index),
    label: labels.get(id),
    evidence: index === route.path.length - 1 ? status : route.edges[index]?.condition,
  }))
  const activeRouteIndex = route.path.lastIndexOf(note.id)
  const activeEdges = new Set(route.edges.map(({ key }) => key))
  const incoming = route.edges.at(-1)?.condition

  return (
    <>
      <section className="erp-dev-skills__conditions" aria-label="当前任务走哪条路">
        <div className="erp-dev-skills__section-head">
          <h3>当前任务走哪条路</h3>
          <Text type="secondary">只读推演</Text>
          <Button
            size="small"
            disabled={!route.choices.length && note.id === topic.entry}
            onClick={() => onChange({ choices: [], step: topic.entry })}
          >
            重置条件
          </Button>
        </div>
        {route.decisions.length ? (
          <div className="erp-dev-skills__decision-list">
            {route.decisions.map(({ node, options, selected }, index) => (
              <div key={node} role="group" aria-label={labels.get(node)} className="erp-dev-skills__condition">
                <Text strong>{labels.get(node)}</Text>
                <div className="erp-dev-skills__options">
                  {options.map((option) => (
                    <Button
                      size="small"
                      key={option.key}
                      aria-pressed={selected === option.key}
                      onClick={() => choose(option, index)}
                    >
                      {projectSkillConditionLabel(option, topic.nodes)}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <div role="status" className="erp-dev-skills__route-status" data-outcome={route.outcome}>
          <strong>{status} · {labels.get(endpoint)}</strong>
          {incoming && route.outcome !== 'condition' ? <span>{incoming}</span> : null}
          {route.outcome === 'return' ? <Button size="small" onClick={revisit}>重新判断</Button> : null}
        </div>
      </section>
      <section className="erp-dev-skills__route" aria-label="执行路径">
        <div className="erp-dev-skills__section-head">
          <h3>执行路径</h3>
          {fullGraph ? (
            <div className="erp-dev-skills__legend" aria-label="图例">
              <span data-style="current">选中步骤</span>
              <span data-style="route">当前路径</span>
              <span>备选</span>
            </div>
          ) : null}
          <Button
            size="small"
            aria-pressed={fullGraph}
            onClick={() => {
              if (!fullGraph) setVisitedFullGraph(true)
              onChange({ fullGraph: !fullGraph })
            }}
          >
            {fullGraph ? '仅看本路径' : '查看全图'}
          </Button>
        </div>
        {fullGraph ? null : (
          <WorkbenchExecutionTrack
            items={items}
            label="当前路径的步骤"
            value={String(activeRouteIndex)}
            onChange={(index) => onChange({ step: route.path[Number(index)] })}
          />
        )}
        {fullGraph || visitedFullGraph ? (
          <div className="erp-dev-skills__flow-chart" hidden={!fullGraph}>
            <MermaidDiagram
              chart={topic.chart}
              label="Skill 执行流程"
              flowchartHtmlLabels={false}
              showSourceOnError={false}
              nativeSize
              defaultZoomMode="reset"
              preserveReadingZoom
              interactiveNodes={topic.nodes.map((node) => ({
                ...node,
                data: {
                  'skill-route': route.path.includes(node.id) ? 'active' : 'alternative',
                  'skill-route-end': node.id === endpoint ? route.outcome : undefined,
                },
              }))}
              interactiveEdges={topic.edges.map((edge) => ({
                id: edge.id,
                key: edge.key,
                data: { 'skill-route': activeEdges.has(edge.key) ? 'active' : 'alternative' },
              }))}
              selectedNodeId={note.id}
              onNodeSelect={(step) => onChange({ step })}
              onStatusChange={graphStatus}
            />
            {graphError ? (
              <Button size="small" onClick={() => onChange({ fullGraph: false })}>返回当前路径</Button>
            ) : null}
          </div>
        ) : null}
      </section>
      <section className="erp-dev-skills__step" aria-label="执行步骤详情" aria-live="polite">
        <div className="erp-dev-skills__section-head">
          <h3>当前步骤 · {note.label}</h3>
          {activeRouteIndex < 0 ? (
            <Text type="secondary">备选步骤</Text>
          ) : null}
          <Link to={buildDevDocsLocation({ path: sourcePath, headingId: note.headingId })}>
            查看 Skill 正文
          </Link>
        </div>
        <dl>
          {PROJECT_SKILL_STEP_FIELDS.map((field) => (
            <div key={field.key} className="erp-dev-skills__step-field" data-step-field={field.key}>
              <dt>{field.label}</dt>
              <dd><Markdown source={note[field.key]} /></dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  )
}
