import { lstat } from 'node:fs/promises'

// 目录时间无法发现文件原地改写。纳入 inode、权限变化和纳秒时间，缺失与读取失败分开。
export async function fileStamp(file) {
  try {
    const { dev, ino, mode, size, mtimeNs, ctimeNs } = await lstat(file, { bigint: true })
    return [dev, ino, mode, size, mtimeNs, ctimeNs].join(':')
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing'
    throw error
  }
}

// A refresh shares work only while it is running. Failed reads are evicted and
// cache age starts after completion; a slow probe must not expire as it arrives.
export function readThroughCache(cache, key, ttlMs, load, { force = false, version, cacheable = () => true } = {}) {
  const current = cache.get(key)
  const previous = current && current.version === version ? current : null
  if (previous?.pending && (!force || previous.force)) return previous.pending
  const age = previous && Date.now() - previous.readAt
  if (previous && !force && age >= 0 && age < ttlMs) {
    return Promise.resolve(previous.value)
  }
  const entry = { force, version }
  const pending = Promise.resolve()
    .then(load)
    .then(
      (value) => {
        if (cache.get(key) === entry) {
          if (!cacheable(value)) cache.delete(key)
          else Object.assign(entry, { value, readAt: Date.now(), pending: null })
        }
        return value
      },
      (error) => {
        if (cache.get(key) === entry) cache.delete(key)
        throw error
      }
    )
  entry.pending = pending
  cache.set(key, entry)
  return pending
}
