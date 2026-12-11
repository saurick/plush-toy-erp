import { RpcErrorCode } from '../../common/consts/errorCodes.generated.js'

export function previewRPCResult(id, data = {}, code = 0, message = 'OK') {
  return { jsonrpc: '2.0', id, result: { code, message, data } }
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// The Style L1 fixtures can answer both Playwright routes and the preview's in-memory fetch.
export function createPreviewTransport(origin, readLocation = () => origin) {
  const routes = new Map()
  const failures = new Map()
  const page = {
    url: readLocation,
    async route(pattern, handler) {
      const path = pattern.slice(2)
      if (!routes.has(path)) routes.set(path, [])
      routes.get(path).push(handler)
    },
  }

  async function fetch(input, init) {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      origin
    )
    const method = init?.method ?? input?.method
    if (
      url.origin !== origin ||
      !/^\/rpc\/[a-z_]+$/u.test(url.pathname) ||
      url.search ||
      method !== 'POST'
    ) {
      return jsonResponse(
        {
          code: RpcErrorCode.METHOD_NOT_ALLOWED,
          message: 'ERP 演示仅使用内存数据',
        },
        403
      )
    }

    const signal = init?.signal ?? input?.signal
    signal?.throwIfAborted()
    let call
    try {
      const body =
        init?.body ??
        (input instanceof Request ? await input.clone().text() : '')
      call = JSON.parse(body)
    } catch {
      return jsonResponse(
        { code: RpcErrorCode.INVALID_PARAM, message: '演示请求格式有误' },
        400
      )
    }
    if (
      call?.jsonrpc !== '2.0' ||
      typeof call.method !== 'string' ||
      !Object.hasOwn(call, 'id')
    ) {
      return jsonResponse(
        { code: RpcErrorCode.INVALID_PARAM, message: '演示请求格式有误' },
        400
      )
    }
    const handlers = routes.get(url.pathname) ?? []
    const unavailable = () =>
      jsonResponse(
        previewRPCResult(
          call.id,
          {},
          RpcErrorCode.INVALID_PARAM,
          '此操作暂未配置演示数据'
        )
      )
    const failure = failures.get(call.method)
    if (failure?.matches(call.params ?? {})) {
      failures.delete(call.method)
      return jsonResponse(
        previewRPCResult(call.id, {}, RpcErrorCode.INTERNAL, failure.message)
      )
    }

    async function dispatch(index) {
      if (index < 0) return unavailable()
      let response
      await handlers[index]({
        request: () => ({
          postDataJSON: () => call,
          headers: () =>
            Object.fromEntries(new Headers(init?.headers ?? input?.headers)),
          url: () => url.href,
        }),
        async fallback() {
          response = await dispatch(index - 1)
          return response.clone()
        },
        async fulfill({
          status = 200,
          contentType = 'application/json',
          headers,
          body,
          json,
        }) {
          response = new Response(
            json === undefined ? body : JSON.stringify(json),
            {
              status,
              headers: { 'Content-Type': contentType, ...headers },
            }
          )
        },
      })
      return response ?? unavailable()
    }

    let response
    try {
      response = await dispatch(handlers.length - 1)
    } catch (error) {
      console.error('演示请求处理失败', url.pathname, call.method, error)
      return jsonResponse(
        previewRPCResult(
          call.id,
          {},
          RpcErrorCode.INTERNAL,
          '演示数据暂时无法读取'
        )
      )
    }
    signal?.throwIfAborted()
    if (response.headers.get('Content-Type')?.includes('application/json')) {
      const { result } = await response.clone().json()
      if (
        result?.code === RpcErrorCode.INVALID_PARAM &&
        /is not supported/u.test(result.message)
      ) {
        return unavailable()
      }
    }
    return response
  }

  return {
    page,
    fetch,
    failNext(method, message, matches = () => true) {
      failures.set(method, { message, matches })
    },
  }
}
