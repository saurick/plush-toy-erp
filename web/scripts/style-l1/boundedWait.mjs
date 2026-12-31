export async function withDeadline(promise, label, timeoutMs = 10_000) {
  // 在调用处保留堆栈，供并行巡检只输出脱敏后的场景文件和行号。
  const timeout = new Error(`${label} timed out after ${timeoutMs} ms`)
  Error.captureStackTrace(timeout, withDeadline)
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(timeout), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
