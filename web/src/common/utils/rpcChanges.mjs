import { RpcRecordChanges } from '../consts/rpcMethods.generated.mjs'

export const RPC_RECORDS_CHANGED = 'erp-rpc-records-changed'

const mutations = new Set(RpcRecordChanges)
let readSource = null

// 只给当前窗口的并排工作区登记来源，不传递表单内容、业务快照或凭据。
export function registerRpcChangeSource(reader) {
  readSource = reader
  return () => { if (readSource === reader) readSource = null }
}

export function captureRpcChangeSource() {
  return readSource?.() || null
}

export function notifyRpcRecordsChanged(domain, method, source) {
  if (!source || !mutations.has(`${domain}.${method}`) || typeof window === 'undefined') return
  window.dispatchEvent(new window.CustomEvent(RPC_RECORDS_CHANGED, {
    detail: Object.freeze({ domain, method, source }),
  }))
}
