import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'

export async function boundedFile(file, maxBytes) {
  const info = await lstat(file)
  if (!info.isFile() || info.isSymbolicLink() || info.size > maxBytes) {
    throw new Error('场景证据文件无效')
  }
  const handle = await open(
    file,
    constants.O_RDONLY + (constants.O_NOFOLLOW || 0) + constants.O_NONBLOCK
  )
  try {
    const opened = await handle.stat()
    if (
      !opened.isFile() ||
      opened.ino !== info.ino ||
      opened.dev !== info.dev ||
      opened.size !== info.size
    ) {
      throw new Error('场景证据读取期间发生变化')
    }
    const value = Buffer.alloc(info.size + 1)
    let size = 0
    while (size < value.length) {
      const result = await handle.read(value, size, value.length - size, null)
      if (!result.bytesRead) break
      size += result.bytesRead
    }
    const after = await handle.stat()
    if (
      size !== info.size ||
      after.mtimeMs !== opened.mtimeMs ||
      after.size !== opened.size
    ) {
      throw new Error('场景证据读取期间发生变化')
    }
    return value.subarray(0, size)
  } finally {
    await handle.close()
  }
}
