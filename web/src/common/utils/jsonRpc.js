// web/src/common/utils/jsonRpc.js
import { getToken, logout, getLoginPath } from '../auth/auth.js'
import { authBus } from '../auth/authBus.js'
import { isAuthFailureCode } from '../consts/errorCodes.js'
import { getUserFacingErrorMessage } from './errorMessage.js'
import { RpcError, rememberRpcResponse, rpcContractError } from './rpcError.js'
import { postRpc } from './rpcUpload.mjs'
import { captureRpcChangeSource, notifyRpcRecordsChanged } from './rpcChanges.mjs'

let globalRpcId = 0
const pausedScopes = new Map()

// 暂停期间直接拒绝新业务请求，不排队、不自动重放写操作。
export function pauseAuthenticatedRpcCalls(authScope) {
  const owner = Symbol(authScope)
  const owners = pausedScopes.get(authScope) || new Set()
  owners.add(owner)
  pausedScopes.set(authScope, owners)
  return () => {
    owners.delete(owner)
    if (owners.size === 0 && pausedScopes.get(authScope) === owners) {
      pausedScopes.delete(authScope)
    }
  }
}

function isSessionRecoveryRequest(url, method) {
  return (
    (url === 'admin' && method === 'me') ||
    (url === 'customer_config' && method === 'get_effective_session') ||
    (url === 'auth' && method === 'logout')
  )
}

function isAbortLikeError(error) {
  return error?.name === 'AbortError' || error?.cause?.name === 'AbortError'
}

function invalidSuccessResponse(httpStatus, requestId) {
  return new RpcError('Invalid JSON-RPC success response from server', {
    httpStatus,
    requestId,
    isInvalidResponse: true,
  })
}

export function requireRpcData(
  result,
  message = '服务器返回的数据不完整，请刷新后重试'
) {
  const data = result?.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw rpcContractError(result, message)
  }
  return data
}

export function requireRpcArray(result, key, message) {
  const data = requireRpcData(result, message)
  if (!Array.isArray(data[key])) {
    throw rpcContractError(result, message)
  }
  return data[key]
}

export function requireRpcEntity(result, key, message) {
  const value = requireRpcData(result, message)[key]
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Number.isSafeInteger(value.id) ||
    value.id <= 0
  ) {
    throw rpcContractError(result, message)
  }
  return value
}

export function requireRpcPage(result, key, message) {
  const data = requireRpcData(result, message)
  if (
    !Array.isArray(data[key]) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    !Number.isSafeInteger(data.limit) ||
    data.limit <= 0 ||
    !Number.isSafeInteger(data.offset) ||
    data.offset < 0 ||
    data[key].length > data.limit ||
    data[key].length > data.total
  ) {
    throw rpcContractError(result, message)
  }
  return data
}

function validateSuccessResponse(json, expectedId, httpStatus, requestId) {
  if (
    !json ||
    typeof json !== 'object' ||
    Array.isArray(json) ||
    json.jsonrpc !== '2.0' ||
    String(json.id) !== expectedId ||
    !Object.hasOwn(json, 'result') ||
    !json.result ||
    typeof json.result !== 'object' ||
    Array.isArray(json.result)
  ) {
    throw invalidSuccessResponse(httpStatus, requestId)
  }
  return json.result
}

export function isRpcAbortError(error) {
  return Boolean(error?.isAbortError || isAbortLikeError(error))
}

export class JsonRpc {
  constructor({
    url,
    basePath = '/rpc',
    authScope = 'admin',
    withAuth = true,
  }) {
    if (!url) {
      throw new Error('JsonRpc: url is required, e.g. "system" or "auth"')
    }
    this.url = url
    this.basePath = basePath
    this.authScope = authScope
    this.withAuth = withAuth
  }

  async call(method, params = {}, options = {}) {
    const changeSource = captureRpcChangeSource()
    const { receiveError = false, signal, withAuth = this.withAuth } = options
    if (
      withAuth &&
      pausedScopes.has(this.authScope) &&
      !isSessionRecoveryRequest(this.url, method)
    ) {
      throw new RpcError('当前页面已暂停操作，请恢复连接后重试', {
        isAbortError: true,
      })
    }
    const id = String(++globalRpcId)

    let response
    let json

    // 自动附带 token。
    const token = withAuth ? getToken(this.authScope) : ''
    const headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    try {
      response = await postRpc(`${this.basePath}/${this.url}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params,
        }),
        signal,
      }, options.onUploadProgress)
    } catch (e) {
      const isAbortError = isAbortLikeError(e)
      throw new RpcError(isAbortError ? 'Request aborted' : 'Network error', {
        isNetworkError: !isAbortError,
        isAbortError,
        cause: e,
      })
    }

    const requestId = response.headers?.get('X-Request-Id')
    try {
      json = await response.json()
    } catch (e) {
      throw new RpcError('Invalid JSON response from server', {
        httpStatus: response.status,
        requestId,
        isInvalidResponse: true,
        cause: e,
      })
    }

    // 1) HTTP 非 2xx
    if (!response.ok) {
      const err = RpcError.fromHttp(response.status, json, requestId)
      emitAuthFailureIfNeeded(err, this.authScope, withAuth, token)
      throw err
    }

    // 2) Kratos 框架级错误
    if (typeof json?.code === 'number' && json.message) {
      const err = RpcError.fromKratos(json, requestId)
      emitAuthFailureIfNeeded(err, this.authScope, withAuth, token)
      if (receiveError) return err
      throw err
    }

    // 3) JSON-RPC error 字段
    if (json?.error) {
      const err = RpcError.fromJsonRpc(json, requestId)
      emitAuthFailureIfNeeded(err, this.authScope, withAuth, token)
      if (receiveError) return err
      throw err
    }

    // 4) 业务错误 result.code != 0
    const result = validateSuccessResponse(json, id, response.status, requestId)
    if (result && typeof result.code === 'number' && result.code !== 0) {
      const err = RpcError.fromBiz(json, requestId)
      emitAuthFailureIfNeeded(err, this.authScope, withAuth, token)
      if (receiveError) return err
      throw err
    }

    // An old response can arrive after logout or an account switch.
    rememberRpcResponse(
      result,
      response.status,
      requestId,
      withAuth && Boolean(token) && getToken(this.authScope) === token
    )
    notifyRpcRecordsChanged(this.url, method, changeSource)
    return result
  }
}

function emitAuthFailureIfNeeded(error, authScope, withAuth, requestToken) {
  if (!withAuth || getToken(authScope) !== requestToken) return
  handleAuthError(error?.code, error?.message, authScope)
}

function handleAuthError(code, message, authScope) {
  // 仅登录态失效才清 token，避免把权限不足误处理成登出。
  if (!isAuthFailureCode(code)) return
  const userMessage = getUserFacingErrorMessage(
    { code, message },
    '登录已过期，请重新登录'
  )

  // 1) 清 token
  logout(authScope)

  // 2) 通知 UI：弹窗 + 跳转交给 React
  authBus.emitUnauthorized?.({
    from: {
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
    },
    message: userMessage,
    loginPath: getLoginPath(authScope),
  })
}
