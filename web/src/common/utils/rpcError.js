// Keep transport metadata off the business result and its serialized snapshots.
const responseMetadata = new WeakMap()
let reportContractFailure

export function observeRpcContractFailures(report) {
  reportContractFailure = report
  return () => {
    if (reportContractFailure === report) reportContractFailure = undefined
  }
}

export function rememberRpcResponse(result, httpStatus, requestId, canReport) {
  responseMetadata.set(result, { httpStatus, requestId, canReport })
}

export function rpcContractError(result, message) {
  const metadata = responseMetadata.get(result)
  const error = new RpcError(message, {
    ...metadata,
    isInvalidResponse: true,
  })
  // Only successful envelopes are registered. Reporting an error must never
  // retry a mutation or turn a failed report into another report.
  if (metadata?.canReport) reportContractFailure?.(error)
  return error
}

export class RpcError extends Error {
  constructor(message, extra = {}) {
    super(message || 'RPC Error')
    Object.setPrototypeOf(this, RpcError.prototype)
    this.name = 'RpcError'

    // 常用字段
    this.code = extra.code ?? null // 业务错误码 / 框架错误码
    this.httpStatus = extra.httpStatus ?? null
    this.requestId =
      typeof extra.requestId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/u.test(extra.requestId)
        ? extra.requestId
        : null
    this.isNetworkError = !!extra.isNetworkError
    this.isAbortError = !!extra.isAbortError
    this.isInvalidResponse = !!extra.isInvalidResponse
    this.json = extra.json ?? null // 原始 JSON 响应
    this.cause = extra.cause // 原始异常（可选）
  }

  // HTTP 非 2xx
  static fromHttp(status, json, requestId) {
    const msg = (json && json.message) || `HTTP error ${status}`
    return new RpcError(msg, {
      code: json?.code ?? status,
      httpStatus: status,
      requestId,
      json,
    })
  }

  // Kratos 错误格式 { code, reason, message, metadata }
  static fromKratos(json, requestId) {
    return new RpcError(json.message || 'Server error', {
      code: json.code,
      httpStatus: 500,
      requestId,
      json,
    })
  }

  // JSON-RPC error 对象或文本。
  static fromJsonRpc(json, requestId) {
    const errObj =
      typeof json.error === 'object'
        ? json.error
        : { message: String(json.error) }
    return new RpcError(errObj.message || 'JSON-RPC error', {
      code: errObj.code,
      requestId,
      json,
    })
  }

  // 我们约定的业务级错误：result.code != 0
  static fromBiz(json, requestId) {
    const result = json.result || {}
    return new RpcError(result.message || 'Business error', {
      code: result.code,
      requestId,
      json,
    })
  }
}
