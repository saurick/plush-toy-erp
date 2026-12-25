// 只有正式 ERP 入口启用原生传输。演示与离线预览必须经过各自隔离的 fetch。
let nativeUploads = false
let handleUnavailable

export function enableRpcUploadProgress(onUnavailable) {
  handleUnavailable = onUnavailable
  nativeUploads = true
}

export function postRpc(url, init, onUploadProgress) {
  if (!nativeUploads || !onUploadProgress) return fetch(url, init)

  return new Promise((resolve, reject) => {
    const { headers, signal, body } = init
    signal?.throwIfAborted()
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    const cleanup = () => signal?.removeEventListener('abort', abort)
    xhr.upload.onloadstart = () => onUploadProgress(0)
    xhr.upload.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total > 0 && loaded < total) {
        onUploadProgress(loaded / total)
      }
    }
    // 请求体发送完毕，仍须等待并校验服务端回执。
    xhr.upload.onload = () => onUploadProgress(1)
    xhr.onabort = () =>
      reject(new DOMException('Request aborted', 'AbortError'))
    xhr.onerror = xhr.ontimeout = () => reject(new TypeError('Network error'))
    xhr.onloadend = cleanup
    xhr.onload = () => {
      const response = {
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        headers: { get: (key) => xhr.getResponseHeader(key) },
        json: () => JSON.parse(xhr.responseText),
      }
      resolve(response)
      if (xhr.status === 503) handleUnavailable?.(response)
    }
    xhr.open(init.method, url)
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value)
    }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      xhr.send(body)
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}
