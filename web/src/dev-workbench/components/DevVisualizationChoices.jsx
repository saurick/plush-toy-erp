import React, { useLayoutEffect, useRef } from 'react'
import { ArrowDownOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { Markdown } from '@/common/components/markdown'
import source from '../../../../docs/design/可视化表达规范.md?raw'
import { documentFigures } from '../config/devDocumentFigureSources.mjs'
import { DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'
import { readVisualizationCardGuidance, readVisualizationChoices, readVisualizationGuideIntro } from '../config/devVisualization.mjs'
import { VISUALIZATION_DOCUMENT } from '../config/devWorkspaceDocumentViews.mjs'
import { ARCHITECTURE_LAYER_GROUPS } from './devDocsDiagram.mjs'
import { DevDocumentReferenceLink, DevReadingLink } from './DevReadingNavigation.jsx'
import DevVisualizationSpecification, {
  isVisualizationReference,
  renderVisualizationReference,
  resolveVisualizationReference,
  useVisualizationSpecification,
} from './DevVisualizationSpecification.jsx'
import { WorkbenchNotice, WorkbenchSection } from './WorkbenchPattern.jsx'

const choices = readVisualizationChoices(source)
const cardIntroduction = readVisualizationGuideIntro(source, 'structural-diagram-forms')
const cardGuidance = readVisualizationCardGuidance(source)
const reading = { fromLabel: '怎么选图', directoryDestination: isVisualizationReference }
const renderLink = (link) => renderVisualizationReference(link, reading)

function FigurePreview({ diagram }) {
  if (diagram.kind === 'architecture') {
    const groups = Object.groupBy(diagram.layers, ({ group }) => group)
    return (
      <div className="erp-dev-visualization__example-preview" aria-label="职责分层预览">
        <ul className="erp-dev-visualization__preview-layers">
          {Object.entries(groups).map(([group, layers]) => (
            <li key={group}>
              <strong>{ARCHITECTURE_LAYER_GROUPS[group]}</strong>
              <span>{layers.map(({ title }) => title).join(' · ')}</span>
            </li>
          ))}
        </ul>
        <small>横切约束{diagram.integration ? ` · ${diagram.integration.title}` : ''}</small>
      </div>
    )
  }

  return (
    <div className="erp-dev-visualization__example-preview erp-dev-visualization__preview-node" aria-label="共同输入与两个办理入口预览">
      <span className="erp-dev-visualization__preview-stage">共同输入</span>
      <ArrowDownOutlined aria-hidden />
      <span className="erp-dev-visualization__preview-stage" data-stage="check">{diagram.node.title}</span>
      <ul>
        {diagram.node.entries.map(({ title, type }) => <li key={title} data-entry-type={type}>{title}</li>)}
      </ul>
    </div>
  )
}

function VisualizationExample({ entry, specificationTrigger }) {
  const [pathname, search] = entry.links[0].to.split('?')
  const figure = pathname === DEV_VISUALIZATION_ROUTE
    ? documentFigures.get(new URLSearchParams(search).get('figure'))
    : null
  const original = entry.links.find(({ to }) => resolveVisualizationReference(to).startsWith('/__dev/docs?'))
  const showFigure = { ...reading, to: entry.links[0].to }
  return (
    <article className="erp-dev-visualization__example">
      {figure ? <FigurePreview diagram={figure.diagram} /> : (
        <WorkbenchNotice tone="warning" title="图例预览暂不可用" />
      )}
      <div className="erp-dev-visualization__example-copy">
        <h4><DevReadingLink {...showFigure}>{entry.label}</DevReadingLink></h4>
        <strong>{entry.question}</strong>
        <p>{entry.interaction}</p>
      </div>
      <div className="erp-dev-visualization__example-actions">
        <DevReadingLink {...showFigure} buttonType="default" size="small" aria-label={`打开图形 ${entry.label}`}>
          打开图形
        </DevReadingLink>
        {original ? (
          <DevReadingLink {...reading} to={resolveVisualizationReference(original.to)} aria-label={`查看正式原文 ${entry.label}`}>
            {original.name}
          </DevReadingLink>
        ) : null}
        <Button type="link" size="small" {...specificationTrigger}>规范</Button>
      </div>
    </article>
  )
}

export default function DevVisualizationChoices({ examples }) {
  const { state } = useLocation()
  const enteredWithRestore = useRef(Boolean(state?.flowRestoreFrame))
  const heading = useRef(null)
  const specification = useVisualizationSpecification()
  const presentation = examples[0]?.presentation

  useLayoutEffect(() => {
    if (!enteredWithRestore.current) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      heading.current?.focus({ preventScroll: true })
    }
  }, [])

  return (
    <WorkbenchSection
      className="erp-dev-visualization__choices"
      title={<span ref={heading} tabIndex={-1}>怎么选图</span>}
      tools={(
        <>
          {!state?.flowReturnFrames?.length && <Link to={DEV_VISUALIZATION_ROUTE}>查看图形目录</Link>}
          <DevDocumentReferenceLink className="erp-dev-reading-link" path={VISUALIZATION_DOCUMENT} headingId="visualization-choices" {...reading}>
            规则源文档
          </DevDocumentReferenceLink>
        </>
      )}
    >
      <p>先确定要回答的问题，再核对规则、数据和证据。按阅读任务查正式图形，按下列九类表达任务选择图形。</p>
      {presentation ? (
        <section className="erp-dev-visualization__choice-section" aria-labelledby="visualization-examples-heading">
          <div className="erp-dev-visualization__choice-heading">
            <h3 id="visualization-examples-heading">结构关系 · {presentation.label}</h3>
            <small>搜索别名 {presentation.aliases.join(' · ')}</small>
          </div>
          <p>{cardIntroduction}</p>
          <dl className="erp-dev-visualization__card-guidance">
            {cardGuidance.map(({ title, description }) => (
              <div key={title}><dt>{title}</dt><dd>{description}</dd></div>
            ))}
          </dl>
          <div className="erp-dev-visualization__examples">
            {examples.map((entry) => (
              <VisualizationExample key={entry.label} entry={entry} specificationTrigger={specification.trigger(entry)} />
            ))}
          </div>
        </section>
      ) : null}
      <section className="erp-dev-visualization__choice-section" aria-labelledby="visualization-choices-heading">
        <h3 id="visualization-choices-heading">九类表达任务</h3>
        {choices.length ? (
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-visualization__choices-table" data-table-lines="fixed" aria-labelledby="visualization-choices-heading">
              <thead>
                <tr><th scope="col">表达类别</th><th scope="col">要回答的问题</th><th scope="col">优先形式</th><th scope="col">选用边界</th></tr>
              </thead>
              <tbody>
                {choices.map(({ value, label, question, preferredForms, rule }) => (
                  <tr key={value} data-category={value}>
                    <th scope="row">
                      <DevReadingLink {...reading} to={resolveVisualizationReference(`#visual-form-${value}`)}>{label}</DevReadingLink>
                    </th>
                    <td>{question}</td>
                    <td><Markdown source={preferredForms} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} /></td>
                    <td><Markdown source={rule} resolveLinkHref={resolveVisualizationReference} renderLink={renderLink} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <WorkbenchNotice tone="error" title="选图规则暂不可用" description="可从规则源文档查看完整规范。" />}
      </section>
      <DevVisualizationSpecification {...specification.drawer} reading={reading} />
    </WorkbenchSection>
  )
}
