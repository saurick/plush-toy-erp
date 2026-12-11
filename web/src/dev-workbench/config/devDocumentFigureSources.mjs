import architectureSource from '../../../../docs/architecture/README.md?raw'
import nodeSource from '../../../../docs/architecture/业务节点驱动规范.md?raw'
import { parseDevDocsDiagram } from '../components/devDocsDiagram.mjs'
import { DOCUMENT_FIGURES } from './devDocumentFigures.mjs'
import { readVisualizationGuideSection } from './devVisualization.mjs'

const documentSources = new Map([
  ['docs/architecture/README.md', architectureSource],
  ['docs/architecture/业务节点驱动规范.md', nodeSource],
])

function readDocumentFigure(figure) {
  const section = readVisualizationGuideSection(documentSources.get(figure.path), figure.anchor)
  const source = section.match(/^```erp-diagram\s*\n([\s\S]+?)^```\s*$/mu)?.[1]
  if (!source) return null
  try {
    return { ...figure, source, diagram: parseDevDocsDiagram(source) }
  } catch {
    return null
  }
}

export const documentFigures = new Map(DOCUMENT_FIGURES.map((figure) => [figure.key, readDocumentFigure(figure)]))
