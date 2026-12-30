import { BrowserReportRoutes } from '../consts/browserReportRoutes.generated.mjs'

const errorNames = new Set([
  'Error',
  'TypeError',
  'ReferenceError',
  'RangeError',
  'SyntaxError',
  'URIError',
  'EvalError',
  'AggregateError',
])
const paths = new Set(BrowserReportRoutes)
const templates = BrowserReportRoutes.filter((path) =>
  path.includes('{page}')
).map((path) => ({ path, segments: path.split('/') }))

export function safeBrowserPath(path) {
  const value =
    String(path || '/')
      .split(/[?#]/u)[0]
      .replace(/\/+$/u, '') || '/'
  if (paths.has(value)) return value
  const parts = value.split('/')
  return (
    templates.find(
      ({ segments }) =>
        segments.length === parts.length &&
        segments.every((segment, index) =>
          segment === '{page}'
            ? Boolean(parts[index])
            : segment === parts[index]
        )
    )?.path ?? '/unknown'
  )
}

function fingerprint(text) {
  let value = 2166136261
  for (const char of text.slice(0, 4000)) {
    // FNV-1a deliberately hashes code units with 32-bit integer operations.
    // eslint-disable-next-line no-bitwise
    value ^= char.charCodeAt(0)
    value = Math.imul(value, 16777619)
  }
  // eslint-disable-next-line no-bitwise
  return (value >>> 0).toString(16).padStart(8, '0')
}

function safeFrames(stack) {
  const frames = []
  for (const line of String(stack || '')
    .slice(0, 16_000)
    .split('\n')) {
    // Parse a frame, never a URL embedded in the message or a query parameter.
    const match = line.match(
      /^(?:\s*at (?:[^\n(]*\()?|[^\s@]*@)(?:https?:\/\/[^\s/?#]+)?(\/(?:assets|src)\/[A-Za-z0-9_./-]{1,180}\.(?:js|jsx|mjs|ts|tsx))(?:\?[^\s/)]*)?:(\d{1,7}):(\d{1,7})\)?\s*$/u
    )
    if (!match) continue
    const frame = `${match[1]}:${match[2]}:${match[3]}`
    if (frame.length <= 210 && !frame.includes('..')) frames.push(frame)
    if (frames.length === 5) break
  }
  return frames
}

export function createBrowserErrorReporter({
  send,
  getPath,
  build = 'unknown',
  now = Date.now,
}) {
  let windowStart = now()
  let sent = 0
  const seen = new Set()
  return (error, kind = 'runtime', originRequestId = undefined) => {
    try {
      // RPC failures already have server request evidence. Report browser faults
      // without serializing messages, arbitrary rejection values or form data.
      if (error?.name === 'RpcError' && originRequestId === undefined) {
        return Promise.resolve(false)
      }
      if (now() - windowStart >= 60_000) {
        windowStart = now()
        sent = 0
        seen.clear()
      }
      const name = errorNames.has(error?.name) ? error.name : 'Error'
      const path = safeBrowserPath(getPath())
      const frames = safeFrames(error?.stack)
      const hash = fingerprint(`${name}:${path}:${frames.join('|')}`)
      const key = `${kind}:${path}:${hash}`
      if (sent >= 10 || seen.has(key)) return Promise.resolve(false)
      sent++
      seen.add(key)
      const originId =
        typeof originRequestId === 'string' &&
        /^[A-Za-z0-9._:-]{1,128}$/u.test(originRequestId)
          ? originRequestId
          : ''
      return Promise.resolve()
        .then(() =>
          send({
            kind,
            error_name: name,
            fingerprint: hash,
            path,
            build: /^(?:local|unknown|[0-9a-f]{40})$/u.test(build)
              ? build
              : 'unknown',
            frames,
            origin_request_id: originId,
          })
        )
        .then(
          () => true,
          () => false
        )
    } catch {
      return Promise.resolve(false)
    }
  }
}

export function installBrowserErrorListeners(target, report) {
  const onError = (event) => {
    if (event.error) report(event.error, 'runtime')
  }
  const onRejection = (event) => {
    report(event.reason, 'unhandled_rejection')
  }
  target.addEventListener('error', onError)
  target.addEventListener('unhandledrejection', onRejection)
  return () => {
    target.removeEventListener('error', onError)
    target.removeEventListener('unhandledrejection', onRejection)
  }
}
