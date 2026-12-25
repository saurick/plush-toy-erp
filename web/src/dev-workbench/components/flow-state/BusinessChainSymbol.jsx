import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { chainMark, notationMarks } from '../../config/devChainSymbols.mjs'
import './businessChainSymbols.css'

export function NotationMark({ kind }) {
  const mark = notationMarks[kind]
  return (
    <svg
      width="1em"
      height="1em"
      viewBox="0 0 20 20"
      data-icon={kind}
      data-notation-mark={kind}
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth={mark.width ?? 1.5}
      strokeDasharray={mark.dash}
      strokeLinejoin="round"
      fill="none"
    >
      <path d={mark.d} />
    </svg>
  )
}

export default function BusinessChainSymbol({ type, terminal }) {
  const kind = chainMark(type, terminal)
  if (!kind) return <DiagramNodeIcon type={type} />
  return (
    <span className="erp-chain-mark" data-node-type-icon={type} aria-hidden="true">
      <NotationMark kind={kind} />
    </span>
  )
}
