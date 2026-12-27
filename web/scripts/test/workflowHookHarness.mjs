import { createElement } from 'react'
import { createReactTestHarness } from './reactRuntime.mjs'
import { installRpcCallHarness } from './rpcApiTestHarness.mjs'

// Keep requests pending until the test chooses their completion order.
export async function createWorkflowHookHarness(
  t,
  { allowLateResponse = false } = {}
) {
  const ui = await createReactTestHarness(t)
  const calls = []
  const setResponse = installRpcCallHarness((cleanup) => t.after(cleanup), {
    allowLateResponse,
  })
  setResponse((method, params, { init, pending }) => {
    const { promise, resolve, reject } = pending
    const call = {
      method,
      params,
      signal: init.signal,
      resolve,
      reject,
      cancelled: false,
    }
    calls.push(call)
    promise.catch((error) => {
      call.cancelled =
        init.signal?.aborted === true && error === init.signal.reason
    })
    return promise
  })
  let value
  function Probe({ useHook, input }) {
    value = useHook(input)
    return null
  }
  return {
    ...ui,
    calls,
    get current() {
      return value
    },
    async render(useHook, input) {
      await ui.render(createElement(Probe, { useHook, input }))
      return value
    },
    async respond(index, data) {
      await ui.act(async () => calls[index].resolve({ data }))
      return value
    },
    async fail(index, error) {
      await ui.act(async () => calls[index].reject(error))
      return value
    },
  }
}
