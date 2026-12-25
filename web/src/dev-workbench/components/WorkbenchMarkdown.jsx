import { Children } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { Markdown } from '@/common/components/markdown'
import { isWorkbenchImplementationLink } from '../pages/devDocsNavigation.mjs'
import { DevDocsDiagram } from './DevDocsDiagram.jsx'

const DOCUMENT_EXAMPLE_LANGUAGES = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'text', 'json', 'jsonc', 'yaml', 'yml', 'http', 'md', 'markdown'])

function renderWorkbenchFence(language, content, sectionTitle) {
  if (language === 'mermaid') return <DiagramViewer chart={content} label={sectionTitle} showSourceOnError={false} />
  if (language === 'erp-diagram') return <DiagramViewer renderer={DevDocsDiagram} diagramKind="illustration" source={content} />
  return DOCUMENT_EXAMPLE_LANGUAGES.has(language) ? undefined : null
}

export default function WorkbenchMarkdown({ renderLink, ...props }) {
  const renderDocumentLink = (link) => {
    if (!isWorkbenchImplementationLink(link.props.href)) return renderLink ? renderLink(link) : link
    const label = Children.toArray(link.props.children)
    const text = label.every((item) => typeof item === 'string') ? label.join('').trim() : ''
    return text && !isWorkbenchImplementationLink(text) ? text : null
  }
  return (
    <Markdown
      {...props}
      renderFence={renderWorkbenchFence}
      renderLink={renderDocumentLink}
    />
  )
}
