import React, { useLayoutEffect, useRef, useState } from 'react'
import { DIAGRAM_DOMAINS } from '../../common/components/diagram/diagramSemantics.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import { ARCHITECTURE_LAYER_GROUPS, parseDevDocsDiagram } from './devDocsDiagram.mjs'

const DIAGRAM_TONES = {
  '--erp-doc-interaction-tone': DIAGRAM_DOMAINS.sales.color,
  '--erp-doc-operation-tone': DIAGRAM_DOMAINS.engineering.color,
  '--erp-doc-data-tone': DIAGRAM_DOMAINS.purchase.color,
}

function TextList({ items }) {
  return <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
}

function LayerSummary({ layer }) {
  return (
    <>
      {layer.summary}
      {layer.extension && (
        <span className="erp-doc-diagram__layer-examples" data-layer-extension>
          <span>可扩展 · {layer.extension}</span>
        </span>
      )}
    </>
  )
}

function ArchitectureLayers({ layers, label, selectedLayer, onSelectLayer, targetLayer }) {
  return (
    <ul className="erp-doc-diagram__layers" aria-label={label}>
      {layers.map((layer, index) => (
        <li key={index} className="erp-doc-diagram__layer" data-emphasis={layer.emphasis || undefined} data-selected={selectedLayer === layer.title || undefined} data-exchange-target={layer.title === targetLayer || undefined}>
          {onSelectLayer ? (
            <button type="button" className="erp-doc-diagram__layer-control" aria-label={layer.title} aria-pressed={selectedLayer === layer.title} onClick={() => onSelectLayer(layer.title)}>
              <strong>{layer.title}</strong>
              <span>
                <LayerSummary layer={layer} />
                {layer.examples && <small>已登记动作 · {layer.examples.join(' · ')}</small>}
              </span>
            </button>
          ) : (
            <>
              <strong>{layer.title}</strong>
              <div>
                <LayerSummary layer={layer} />
                {layer.examples && (
                  <div className="erp-doc-diagram__layer-examples">
                    <span>已登记动作</span>
                    <TextList items={layer.examples} />
                  </div>
                )}
              </div>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

function ArchitectureExchangeConnector() {
  const ref = useRef(null)
  const [geometry, setGeometry] = useState(null)
  useLayoutEffect(() => {
    const frame = ref.current.parentElement
    const source = frame.querySelector('[data-exchange-source]')
    const target = frame.querySelector('[data-exchange-target]')
    if (!source || !target) return undefined
    const measure = () => {
      const frameBox = frame.getBoundingClientRect()
      const from = source.getBoundingClientRect()
      const to = target.getBoundingClientRect()
      if (from.left <= to.right || !frameBox.width || !frameBox.height) {
        setGeometry(null)
        return
      }
      const startX = from.left - frameBox.left
      const startY = from.top + from.height / 2 - frameBox.top
      const endX = to.right - frameBox.left + 1
      const endY = to.top + to.height / 2 - frameBox.top
      const elbow = (startX + endX) / 2
      setGeometry({
        viewBox: `0 0 ${frameBox.width} ${frameBox.height}`,
        path: `M${startX} ${startY} H${elbow} V${endY} H${endX} M${endX + 5} ${endY - 3} L${endX} ${endY} L${endX + 5} ${endY + 3}`,
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(source)
    observer.observe(target)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <svg ref={ref} className="erp-doc-diagram__exchange-connector" aria-hidden="true" focusable="false" viewBox={geometry?.viewBox}>
      <path d={geometry?.path} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function ArchitectureIntegrationPaths({ diagram, activePath, onPathChange, selectedLayer, onSelectLayer }) {
  const { title, paths, client, entry, usecase, targetLayer, evidence } = diagram.integration
  const layerNumber = diagram.layers.findIndex((layer) => layer.title === targetLayer) + 1
  const Path = onPathChange ? 'button' : 'div'
  const DomainEndpoint = onSelectLayer ? 'button' : 'div'
  return (
    <section className="erp-doc-diagram__side erp-doc-diagram__exchange" aria-label={title}>
      <div>
        <strong>{title}</strong>
        <div className="erp-doc-diagram__scope">外部系统通过受控 API 接入 <strong>L{layerNumber} {targetLayer}</strong></div>
      </div>
      <div className="erp-doc-diagram__exchange-paths" role={onPathChange ? 'group' : undefined} aria-label={onPathChange ? '选择接入路径' : undefined}>
        {Object.entries(paths).map(([key, path]) => (
          <Path
            key={key}
            className="erp-doc-diagram__exchange-choice"
            data-exchange-path={key}
            type={onPathChange ? 'button' : undefined}
            aria-label={onPathChange ? path.title : undefined}
            aria-pressed={onPathChange ? key === activePath : undefined}
            onClick={onPathChange ? () => onPathChange(key) : undefined}
          >
            <span className="erp-doc-diagram__exchange-label">
              <strong>{path.title}</strong>
              <span className="erp-doc-diagram__exchange-status" data-future={path.state === 'example' || undefined}>{path.status}</span>
            </span>
            <span className="erp-doc-diagram__exchange-flow">
              <span>{path.from}</span><span aria-hidden="true">→</span><span>{path.through}</span>
            </span>
            {!onPathChange && <small>{path.note}</small>}
          </Path>
        ))}
      </div>
      <div className="erp-doc-diagram__exchange-flow" role="group" aria-label="调用方式">
        <span>{client.direct}</span>
        <span>或</span>
        <span><strong>{client.sdk}</strong><small>{client.status}</small></span>
      </div>
      <div className="erp-doc-diagram__exchange-join">任一路径均经受控入口 <span aria-hidden="true">↓</span></div>
      <div className="erp-doc-diagram__exchange-flow" data-controlled="true">
        <div className="erp-doc-diagram__controlled-interface"><strong>{entry.title}</strong><small>{entry.summary}</small></div>
        <span aria-hidden="true">←</span>
        <DomainEndpoint
          className="erp-doc-diagram__domain-endpoint"
          type={onSelectLayer ? 'button' : undefined}
          aria-label={onSelectLayer ? usecase.title : undefined}
          aria-pressed={onSelectLayer ? selectedLayer === targetLayer : undefined}
          data-exchange-source
          onClick={onSelectLayer ? () => onSelectLayer(targetLayer) : undefined}
        >
          <strong>{usecase.title}</strong><small>{usecase.summary}</small>
        </DomainEndpoint>
      </div>
      <p className="erp-doc-diagram__exchange-target">领域用例所属职责 <strong>{targetLayer}</strong></p>
      <dl className="erp-doc-diagram__exchange-evidence" aria-label="接入现状">
        {evidence.map(({ title, summary }, index) => <div key={index}><dt>{title}</dt><dd>{summary}</dd></div>)}
      </dl>
      {onPathChange && <div className="erp-doc-diagram__exchange-footer">{paths[activePath]?.note}</div>}
    </section>
  )
}

function ArchitectureDiagram({ diagram, selectedLayer, onSelectLayer, activePath, onPathChange }) {
  const { integration } = diagram
  const groups = new Map()
  if (diagram.layers[0].group) {
    for (const layer of diagram.layers) {
      if (!groups.has(layer.group)) groups.set(layer.group, [])
      groups.get(layer.group).push(layer)
    }
  }
  return (
    <div className="erp-doc-diagram__architecture" data-integration={Boolean(integration) || undefined}>
      <div>
        <div className="erp-doc-diagram__layer-order">职责阅读顺序 · 从上到下</div>
        {groups.size ? (
          <ol className="erp-doc-diagram__groups" aria-label="职责分层">
            {[...groups].map(([group, layers]) => (
              <li className="erp-doc-diagram__group" data-layer-group={group} key={group}>
                <strong className="erp-doc-diagram__group-title">{ARCHITECTURE_LAYER_GROUPS[group]}</strong>
                <ArchitectureLayers layers={layers} selectedLayer={selectedLayer} onSelectLayer={onSelectLayer} targetLayer={integration?.targetLayer} />
              </li>
            ))}
          </ol>
        ) : <ArchitectureLayers layers={diagram.layers} label="职责分层" selectedLayer={selectedLayer} onSelectLayer={onSelectLayer} targetLayer={integration?.targetLayer} />}
      </div>
      {integration && <ArchitectureExchangeConnector />}
      <div className="erp-doc-diagram__architecture-notes">
        {integration && (
          <ArchitectureIntegrationPaths
            diagram={diagram}
            activePath={activePath}
            onPathChange={onPathChange}
            selectedLayer={selectedLayer}
            onSelectLayer={onSelectLayer}
          />
        )}
        <section className="erp-doc-diagram__side erp-doc-diagram__crosscutting" aria-label="贯穿各层">
          <strong>横切约束</strong>
          <div className="erp-doc-diagram__scope">适用于全部职责层</div>
          <TextList items={diagram.crosscutting} />
        </section>
      </div>
    </div>
  )
}

const ENTRY_LABELS = { human: '人工办理', system: '受控系统' }
const PATH_FIELDS = [
  ['rules', '条件'],
  ['actions', '办理'],
  ['blocked', '未满足时'],
  ['output', '读回结果'],
]

function EntryPath({ path }) {
  return (
    <dl className="erp-doc-diagram__entry-path">
      {PATH_FIELDS.map(([field, label]) => (
        <div key={field} data-path-field={field}>
          <dt>{label}</dt>
          <dd><TextList items={path[field]} /></dd>
        </div>
      ))}
    </dl>
  )
}

function NodeRulesAndActions({ rules, actions, shared }) {
  if (!rules && !actions) return null
  const List = shared ? 'ul' : 'ol'
  return (
    <List className="erp-doc-diagram__details" aria-label={shared ? '各入口共用的规则与动作' : '先核验规则，再执行动作'}>
      {rules && <li>{(!shared || actions) && <strong>{shared ? '共用条件' : '核验规则'}</strong>}<TextList items={rules} /></li>}
      {actions && <li><strong>{shared ? '各入口共用动作' : '执行动作'}</strong><TextList items={actions} /></li>}
    </List>
  )
}

function BusinessNode({ node, independentPaths }) {
  const commonDetails = <NodeRulesAndActions rules={node.rules} actions={node.actions} shared={independentPaths} />
  return (
    <>
      <div className={independentPaths ? 'erp-doc-diagram__shared' : undefined}>
        <div className="erp-doc-diagram__node-title">
          <strong>{node.title}</strong>
          {node.identifier && <code>{node.identifier}</code>}
        </div>
        {independentPaths && commonDetails}
      </div>
      <section aria-label="办理入口">
        {!independentPaths && <strong>可用入口</strong>}
        <ul className="erp-doc-diagram__entries" data-entry-path-count={independentPaths ? node.entries.length : undefined}>
          {node.entries.map((entry, index) => (
            <li className="erp-doc-diagram__entry" data-entry-type={entry.type} key={index}>
              <div>
                <span className="erp-doc-diagram__entry-type">{ENTRY_LABELS[entry.type]}</span>
                <strong>{entry.title}</strong>
                <div>{entry.summary}</div>
              </div>
              {entry.path && <EntryPath path={entry.path} />}
            </li>
          ))}
        </ul>
      </section>
      {!independentPaths && commonDetails}
      {node.transaction && (
        <div className="erp-doc-diagram__transaction"><strong>{independentPaths ? '共同事务边界' : '事务与回执'}</strong> {node.transaction}</div>
      )}
    </>
  )
}

function NodeDiagram({ diagram }) {
  const independentPaths = Boolean(diagram.node.entries[0].path)
  return (
    <>
      <ol
        className="erp-doc-diagram__path"
        data-entry-paths={independentPaths || undefined}
        aria-label={independentPaths ? '共同输入与各自的办理路径' : '输入、办理和输出的顺序'}
      >
        <li className="erp-doc-diagram__stage" data-node-stage="input">
          <strong className="erp-doc-diagram__stage-title">{independentPaths ? '共同输入' : '输入'}</strong>
          <TextList items={diagram.input} />
          <span className="erp-doc-diagram__next" aria-hidden="true" />
        </li>
        <li className={independentPaths ? 'erp-doc-diagram__node' : 'erp-doc-diagram__stage erp-doc-diagram__node'} data-node-stage="operation">
          <BusinessNode node={diagram.node} independentPaths={independentPaths} />
          {diagram.output && <span className="erp-doc-diagram__next" aria-hidden="true" />}
        </li>
        {diagram.output && (
          <li className="erp-doc-diagram__stage" data-node-stage="output">
            <strong className="erp-doc-diagram__stage-title">输出</strong>
            <TextList items={diagram.output} />
          </li>
        )}
      </ol>
      <section className="erp-doc-diagram__related" aria-label="关联对象">
        <strong>关联对象</strong>
        <TextList items={diagram.related} />
      </section>
    </>
  )
}

export function documentLegend(diagram) {
  if (diagram.kind === 'architecture') {
    return [
      { label: '分层框 · 同一层的职责与边界' },
      ...(diagram.layers[0].group ? [{ label: '分组标题 · 相关职责层' }] : []),
      ...(diagram.integration ? [{ label: '接入线 · 外部系统的目标层' }] : []),
    ]
  }
  return [
    { label: '箭头 · 信息传递方向' },
    { label: '关联对象 · 办理时涉及的资料' },
  ]
}

export function DevDocsDiagram({ source, inline = false, selectedLayer, onSelectLayer, activePath, onPathChange, showCaption = true }) {
  let diagram
  try {
    diagram = parseDevDocsDiagram(source)
  } catch {
    return (
      <figure className="erp-doc-diagram erp-doc-diagram--invalid">
        <figcaption>图示无法显示，请查阅本节说明。</figcaption>
      </figure>
    )
  }
  const caption = showCaption && !inline
  const drawing = (
    <figure className="erp-doc-diagram" data-doc-diagram={diagram.kind} style={DIAGRAM_TONES} aria-label={caption ? undefined : diagram.title}>
      {caption && <figcaption>{diagram.title}</figcaption>}
      {diagram.kind === 'architecture'
        ? (
          <ArchitectureDiagram
            diagram={diagram}
            selectedLayer={selectedLayer}
            onSelectLayer={onSelectLayer}
            activePath={activePath}
            onPathChange={onPathChange}
          />
        )
        : <NodeDiagram diagram={diagram} />}
    </figure>
  )
  if (!inline) return drawing
  return (
    <DiagramViewer
      renderer={WorkbenchDiagramCanvas}
      diagramKind="illustration"
      legendItems={documentLegend(diagram)}
      title={diagram.title}
      layout="inline"
      directionBreakpoint={diagram.integration ? 720 : 592}
    >
      {drawing}
    </DiagramViewer>
  )
}
