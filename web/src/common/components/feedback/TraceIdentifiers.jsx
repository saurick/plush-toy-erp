import React from 'react'
import ClipboardCopyButton from './ClipboardCopyButton.jsx'

export function jaegerTraceURL(traceID, base) {
  if (!base || !/^[a-f0-9]{32}$/iu.test(traceID) || /^0+$/u.test(traceID)) return ''
  try {
    const url = new URL(base)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return ''
    url.pathname = `${url.pathname.replace(/\/+$/u, '')}/trace/${traceID.toLowerCase()}`
    return url.href
  } catch {
    return ''
  }
}

export default function TraceIdentifiers({ requestID, traceID, label, base = import.meta.env.VITE_JAEGER_UI_URL }) {
  const request = typeof requestID === 'string' ? requestID.trim() : ''
  const trace = typeof traceID === 'string' ? traceID.trim() : ''
  if (!request && !trace) return null
  const local = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname)
  const href = jaegerTraceURL(trace, base ?? (local ? 'http://127.0.0.1:16686' : ''))
  return (
    <div style={{ overflowWrap: 'anywhere' }}>
      {label && <strong>{label}</strong>}
      {request && <div>请求号 <code>{request}</code><ClipboardCopyButton label="请求号" text={request} /></div>}
      {trace && <div>调用链 ID <code>{trace}</code><ClipboardCopyButton label="调用链 ID" text={trace} /></div>}
      {href && <a href={href} target="_blank" rel="noopener noreferrer">查看 Jaeger 调用链</a>}
    </div>
  )
}
