import React from 'react'
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import { Link } from 'react-router-dom'
import {
  getProjectGraphRelations,
  projectGraphEdgeKey,
  projectGraphLineKind,
} from '../config/devProjectGraph.mjs'
import { DEV_PROJECT_GRAPH_EXAMPLES } from '../config/devRelationshipPerspectives.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SOURCES } from '../config/devSystemArchitecture.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'

export function RelationshipCard({
  title,
  graph,
  headingProps,
  legend,
  children,
}) {
  return (
    <section className="erp-dev-relations__card" aria-label={title}>
      <header className="erp-dev-relations__card-header">
        <div className="erp-dev-relations__card-title">
          <h3 {...headingProps}>{title}</h3>
          <span className="erp-dev-relations__count">
            {graph.nodes.length} 个节点 · {graph.edges.length} 条关系
          </span>
        </div>
        {legend}
      </header>
      {children}
    </section>
  )
}

function Swatch({ kind }) {
  return (
    <i
      className={`erp-dev-relations__swatch erp-dev-relations-line--${kind}`}
      aria-hidden="true"
    />
  )
}

export function RelationshipLegend({ graph, reading, highlightReturns }) {
  const kinds = new Set(
    graph.edges.map((edge) => projectGraphLineKind(edge, highlightReturns))
  )
  const labels = {
    base: reading.relation,
    reference: reading.reference,
    return: '退回与重试',
  }
  return (
    <div className="erp-dev-relations__legend" aria-label="连线图例">
      {['base', 'reference', 'return']
        .filter((kind) => kinds.has(kind))
        .map((kind) => (
          <span key={kind}>
            <Swatch kind={kind} />
            {labels[kind]}
          </span>
        ))}
      {graph.nodes.some(({ shape }) => shape === 'cylinder') ? (
        <span>
          <i className="erp-dev-relations__storage-key" aria-hidden="true" />
          数据库与附件存储
        </span>
      ) : null}
    </div>
  )
}

function RelationshipPeer({
  children,
  target,
  edge,
  highlightReturns,
  onSelect,
  meaning,
  showMeaning = true,
}) {
  return (
    <button
      type="button"
      className="erp-dev-relations__peer"
      data-peer={target.id}
      aria-label={`查看${target.label}，${meaning}`}
      onClick={() => onSelect(target.id, 'peer')}
    >
      <Swatch kind={projectGraphLineKind(edge, highlightReturns)} />
      <span>
        {children}
        {showMeaning && meaning ? <small>{meaning}</small> : null}
      </span>
      <RightOutlined aria-hidden="true" />
    </button>
  )
}

function edgeMeaning(edge, reading) {
  if (edge.label) return edge.label
  if (edge.kind === 'return') return '退回与重试'
  return edge.kind === 'reference' ? reading.reference : reading.relation
}

function RelationshipEdgeIndex({ graph, reading, highlightReturns, onSelect }) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  return (
    <div className="erp-dev-relations__edge-index">
      {graph.edges.map((edge) => (
        <RelationshipPeer
          key={projectGraphEdgeKey(edge)}
          edge={edge}
          target={nodes.get(edge.to)}
          onSelect={onSelect}
          highlightReturns={highlightReturns}
          meaning={edgeMeaning(edge, reading)}
        >
          {nodes.get(edge.from).label}
          {graph.directed ? ' → ' : ' — '}
          {nodes.get(edge.to).label}
        </RelationshipPeer>
      ))}
    </div>
  )
}

function RelationshipNeighbors({
  graph,
  id,
  reading,
  highlightReturns,
  onSelect,
  showMeaning,
}) {
  return getProjectGraphRelations(graph, id).map(({ label, entries }) => (
    <section
      className="erp-dev-relations__neighbors"
      key={label}
      aria-label={label}
    >
      <h4>
        {label}
        <span className="erp-dev-relations__count">{entries.length}</span>
      </h4>
      {entries.length ? (
        entries.map(({ node, edge }) => (
          <RelationshipPeer
            key={projectGraphEdgeKey(edge)}
            target={node}
            edge={edge}
            onSelect={onSelect}
            highlightReturns={highlightReturns}
            meaning={edgeMeaning(edge, reading)}
            showMeaning={showMeaning}
          >
            {node.label}
          </RelationshipPeer>
        ))
      ) : (
        <span className="erp-dev-relations__count">图中无{label}</span>
      )}
    </section>
  ))
}

function RelationshipNodeEvidence({ node }) {
  if (!node.sources?.length) return null
  return (
    <section className="erp-dev-relations__node-evidence">
      <h3>
        节点依据{' '}
        <span className="erp-dev-relations__count">{node.sources.length}</span>
      </h3>
      <ul>
        {node.sources.map((key) => {
          const source = DEV_SYSTEM_ARCHITECTURE_SOURCES[key]
          return (
            <li key={key}>
              <Link to={source.route ?? buildDevDocsLocation(source)}>
                {source.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function RelationshipInspector({
  graph,
  selectedId,
  onSelect,
  reading,
  highlightReturns = true,
  presentation = 'side',
  onPrevious,
  onRelated,
  onClear,
}) {
  const node = graph.nodes.find(({ id }) => id === selectedId)
  const neighbors = (
    <RelationshipNeighbors
      graph={graph}
      id={selectedId}
      reading={reading}
      highlightReturns={highlightReturns}
      onSelect={onSelect}
      showMeaning={presentation !== 'side'}
    />
  )
  return (
    <section
      className="erp-dev-relations__inspector"
      data-inspector-layout={presentation}
      aria-label="节点关系说明"
    >
      {node ? (
        <>
          <div className="erp-dev-relations__node-intro">
            <span className="erp-dev-relations__current">当前节点</span>
            <h3 tabIndex={-1} data-current-node={node.id}>
              {node.label}
            </h3>
            <p>{node.description}</p>
          </div>
          {presentation === 'side' ? (
            neighbors
          ) : (
            <div className="erp-dev-relations__neighbor-columns">
              {neighbors}
            </div>
          )}
          <RelationshipNodeEvidence node={node} />
          {onPrevious || node.relatedExample || onClear ? (
            <div className="erp-dev-relations__node-actions">
              {onPrevious ? (
                <Button
                  size="small"
                  type="link"
                  icon={<ArrowLeftOutlined aria-hidden="true" />}
                  onClick={onPrevious}
                >
                  返回上一节点
                </Button>
              ) : null}
              {node.relatedExample && onRelated ? (
                <Button
                  size="small"
                  type="link"
                  data-related-example={node.relatedExample}
                  onClick={() => onRelated(node.relatedExample)}
                >
                  相关专题 ·{' '}
                  {DEV_PROJECT_GRAPH_EXAMPLES[node.relatedExample].name}{' '}
                  <ArrowRightOutlined aria-hidden="true" />
                </Button>
              ) : null}
              {onClear ? (
                <Button size="small" type="link" onClick={onClear}>
                  显示全部关系
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="erp-dev-relations__node-intro">
            <h3 tabIndex={-1} data-current-node="">
              全部关系
            </h3>
          </div>
          <RelationshipEdgeIndex
            graph={graph}
            reading={reading}
            highlightReturns={highlightReturns}
            onSelect={onSelect}
          />
        </>
      )}
    </section>
  )
}

export function RelationshipTrace({
  graph,
  sections,
  selectedId,
  onSelect,
  inspector,
}) {
  const groups = sections ?? [{ id: 'nodes', nodes: graph.nodes }]
  return (
    <RelationshipCard title="逐点追踪" graph={graph}>
      <div className="erp-dev-relations__trace">
        <nav className="erp-dev-relations__node-index" aria-label="图中节点">
          <h4>图中节点</h4>
          {groups.map(({ id, name, nodes }) => (
            <div className="erp-dev-relations__index-group" key={id}>
              {name ? <h4>{name}</h4> : null}
              <div className="erp-dev-relations__index-items">
                {nodes.map((node) => (
                  <button
                    type="button"
                    className="erp-dev-relations__index-item"
                    key={node.id}
                    data-trace-node={node.id}
                    aria-pressed={selectedId === node.id}
                    onClick={() => onSelect(node.id, 'index')}
                  >
                    {node.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        {inspector}
      </div>
    </RelationshipCard>
  )
}
