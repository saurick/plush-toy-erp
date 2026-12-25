import source from '../../../../../docs/design/可视化表达规范.md?raw'
import { notationMarks } from '../../config/devChainSymbols.mjs'
import { readBpmnSymbols } from '../../config/devVisualization.mjs'
import { DevDocumentReferenceLink } from '../DevReadingNavigation.jsx'
import './businessConnectionRules.css'

const symbols = readBpmnSymbols(source)

export const bpmnSymbolTypes = Object.fromEntries(symbols.map(({ kind, label, meaning }) => [kind, {
  name: label,
  hint: meaning,
  sample: (
    <svg width="30" height="22" viewBox="-23 -16 46 32" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <SymbolShape kind={kind} />
    </svg>
  ),
}]))

export function Gateway({ kind, x, y }) {
  return (
    <g data-gateway={kind} transform={`translate(${x} ${y})`} stroke="currentColor">
      <path d="M0 -12 L12 0 0 12 -12 0 Z" fill="var(--erp-surface-bg)" strokeWidth="1.4" />
      {kind === 'inclusive' ? <circle r="6" fill="none" strokeWidth="2" /> : (
        <path d={kind === 'parallel' ? 'M-6 0 H6 M0 -6 V6' : 'M-4.5 -4.5 L4.5 4.5 M-4.5 4.5 L4.5 -4.5'} strokeWidth="2.4" />
      )}
    </g>
  )
}

export function TaskMarker({ kind }) {
  if (kind === 'manual') {
    return <path stroke="currentColor" fill="none" strokeWidth="1.2" strokeLinejoin="round" d="M1 6L6 2Q8 1 8 3L6 5H15Q18 5 16 7H9H15Q18 8 15 10H9H14Q16 11 14 12H9H12Q14 14 11 15H6L1 13Z" />
  }
  return <path d={notationMarks[kind].d} transform="scale(.85)" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinejoin="round" />
}

function SymbolShape({ kind }) {
  switch (kind) {
    case 'start': return <circle r="11" />
    case 'intermediate': return <><circle r="11" /><circle r="8" /></>
    case 'end': return <circle r="10" strokeWidth="3.5" />
    case 'task': return <rect x="-18" y="-11" width="36" height="22" rx="5" />
    case 'user':
    case 'service':
    case 'manual':
      return <><rect x="-20" y="-13" width="40" height="26" rx="5" /><g transform="translate(-17 -10)"><TaskMarker kind={kind} /></g></>
    case 'subprocess':
      return <><rect x="-19" y="-13" width="38" height="26" rx="5" /><path d="M-5 1H5V11H-5Z M-3 6H3 M0 3V9" /></>
    case 'timer':
      return <><circle r="13" /><circle r="10" /><path d="M-4 -4L0 0 4 -6 M0 -10V-8 M0 8V10 M-10 0H-8 M8 0H10" /></>
    case 'messageevent':
      return <><circle r="13" /><circle r="10" /><path d="M-7 -5H7V5H-7Z M-7 -5L0 0 7 -5" /></>
    case 'boundary':
      return <><rect x="-21" y="-13" width="32" height="20" rx="5" /><circle cx="11" cy="7" r="7" fill="var(--erp-surface-bg)" /><circle cx="11" cy="7" r="5" /><path d="M9 5L11 7 13 4" /></>
    case 'inclusive':
    case 'exclusive':
    case 'parallel': return <Gateway kind={kind} x={0} y={0} />
    case 'sequence': return <><path d="M-21 0 H15" /><path d="M13 -4 L21 0 13 4 Z" fill="currentColor" /></>
    case 'message': return <><circle cx="-18" r="3" /><path d="M-15 0 H20" strokeDasharray="5 3" /><path d="M13 -5 L21 0 13 5" /></>
    case 'pool': return <path d="M-20 -11 H20 V11 H-20 Z M-12 -11 V11" />
    case 'lane': return <path d="M-20 -11 H20 V11 H-20 Z M-12 -11 V11 M-12 0 H20" />
    default: throw new Error('未定义的 BPMN 符号')
  }
}

export default function BpmnLegend() {
  return (
    <section className="erp-bpmn-legend" aria-label="BPMN 标准图例">
      <header>
        <strong>BPMN 2.0 标准图例</strong>
        <span>任务和分支看流程符号，业务领域和记录属性看 ERP 标记。</span>
        <nav aria-label="建模依据">
          <a href="https://www.iso.org/standard/62652.html" target="_blank" rel="noopener noreferrer">国际标准 ISO/IEC 19510:2013</a>
          <DevDocumentReferenceLink path="docs/architecture/各类流程建模边界评审.md" headingId="bpmn-scope">建模范围</DevDocumentReferenceLink>
          <DevDocumentReferenceLink path="docs/design/可视化表达规范.md" headingId="bpmn-notation">画法规范</DevDocumentReferenceLink>
        </nav>
      </header>
      {symbols.length ? (
        <dl>
          {symbols.map(({ kind, label, appearance, meaning }) => (
            <div key={kind}>
              <dt>
                <svg viewBox="-23 -15 46 30" role="img" aria-label={appearance} data-bpmn={kind} fill="none" stroke="currentColor" strokeWidth="1.5">
                  <SymbolShape kind={kind} />
                </svg>
                {label}
              </dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      ) : <p role="status">标准图例暂不可读，请核对《可视化表达规范》中的 BPMN 符号表。</p>}
    </section>
  )
}
