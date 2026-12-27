function abortReason(signal) {
  return signal.reason ?? new DOMException('Aborted', 'AbortError')
}

// A late response is a separate race from a transport that honours cancellation.
export function installRpcCallHarness(
  registerCleanup,
  { allowLateResponse = false } = {}
) {
  const originalFetchDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'fetch'
  )
  let rpcCall
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    async value(url, init) {
      if (typeof rpcCall !== 'function') {
        throw new Error('RPC test handler is not configured')
      }
      const signal = allowLateResponse ? undefined : init.signal
      if (signal?.aborted) throw abortReason(signal)
      const request = JSON.parse(init.body)
      const pending = Promise.withResolvers()
      const invoke = () => {
        try {
          const value = rpcCall(request.method, request.params, {
            init,
            url,
            pending,
          })
          if (value !== pending.promise) {
            Promise.resolve(value).then(pending.resolve, pending.reject)
          }
        } catch (error) {
          pending.reject(error)
        }
      }
      const cancel = () => pending.reject(abortReason(signal))
      signal?.addEventListener('abort', cancel, { once: true })
      let result
      try {
        invoke()
        result = await pending.promise
      } finally {
        signal?.removeEventListener('abort', cancel)
      }
      return {
        ok: true,
        status: 200,
        async json() {
          if (signal?.aborted) throw abortReason(signal)
          return { jsonrpc: '2.0', id: request.id, result }
        },
      }
    },
  })
  registerCleanup(() => {
    if (originalFetchDescriptor) {
      Object.defineProperty(globalThis, 'fetch', originalFetchDescriptor)
    } else delete globalThis.fetch
  })
  return (call) => {
    rpcCall = call
  }
}

export function mockRpc(t) {
  return installRpcCallHarness((cleanup) => t.after(cleanup))
}
