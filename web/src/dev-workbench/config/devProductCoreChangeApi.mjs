import { PRODUCT_CHANGE_API, ProductChangeError } from './devProductCoreChangeRecords.mjs'

const LEGACY_DATABASE = 'plush-workbench-product-changes'
let legacyMigration

function readLegacyRecords() {
  if (!globalThis.indexedDB) return Promise.resolve([])
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(LEGACY_DATABASE, 1)
    let missing = false
    request.onupgradeneeded = () => {
      missing = true
      request.transaction.abort()
    }
    request.onerror = () => {
      if (missing) resolve([])
      else reject(new ProductChangeError('legacyRead'))
    }
    request.onsuccess = () => {
      const database = request.result
      try {
        const transaction = database.transaction('records', 'readonly')
        const read = transaction.objectStore('records').getAll()
        transaction.oncomplete = () => { database.close(); resolve(read.result) }
        transaction.onabort = () => { database.close(); reject(new ProductChangeError('legacyRead')) }
      } catch {
        database.close()
        reject(new ProductChangeError('legacyRead'))
      }
    }
  })
}

async function requestProductChanges(body, signal) {
  const response = await fetch(PRODUCT_CHANGE_API, body === undefined ? { cache: 'no-store', signal } : {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) throw new ProductChangeError(payload?.code || 'unavailable')
  return payload
}

async function migrateLegacy() {
  const records = await readLegacyRecords()
  if (!records.length) return
  try {
    const receipt = await requestProductChanges({ action: 'import', records })
    if (receipt.imported + receipt.alreadyPresent !== records.length) throw new ProductChangeError('legacyImport')
  } catch {
    throw new ProductChangeError('legacyImport')
  }
}

export async function readProductChangeRecords() {
  if (!legacyMigration) legacyMigration = migrateLegacy().catch((error) => { legacyMigration = null; throw error })
  await legacyMigration
  return listProductChangeRecords()
}

// 只有打开变更台账才迁入旧记录。总览始终只读。
export async function listProductChangeRecords(signal) {
  const { records } = await requestProductChanges(undefined, signal)
  if (!Array.isArray(records)) throw new ProductChangeError('unavailable')
  return records
}

export const readChangeList = (_, params, signal) => listProductChangeRecords(signal)

export async function saveProductChangeRecord(command) {
  const { record } = await requestProductChanges(command)
  return record
}

export function createProductChangeRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const hex = Array.from(bytes, (part) => part.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${'89ab'[bytes[8] % 4]}${hex.slice(17, 20)}`,
    hex.slice(20),
  ].join('-')
}
