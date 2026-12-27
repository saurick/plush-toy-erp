import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { prepareChangeWrite } from './productChangeFiles.mjs'
import {
  appendChangeEvidence,
  applyProductChange,
  normalizeLegacyProductChange,
  ProductChangeError,
} from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'

export const CHANGE_DATABASE = 'plush_workbench_changes'
export const CHANGE_APP_ROLE = 'plush_changes_app'
const STORE_IDENTITY = 'plush-workbench-changes'
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu
const DIGEST = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function productChangeStateDirectory(env = process.env) {
  return path.resolve(env.PLUSH_WORKBENCH_CHANGE_STATE_DIR ||
    path.join(env.XDG_STATE_HOME || path.join(homedir(), '.local/state'), 'plush-workbench', 'changes'))
}

export function productChangeRuntimeFile(env = process.env) {
  return env.PLUSH_WORKBENCH_CHANGE_DSN_FILE || path.join(productChangeStateDirectory(env), 'runtime.dsn')
}

async function readConnection() {
  const file = productChangeRuntimeFile()
  try {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.mode % 0o100 !== 0 || stat.size > 4096) throw new ProductChangeError('unavailable')
    const dsn = (await readFile(file, 'utf8')).trim()
    const url = new URL(dsn)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.pathname !== `/${CHANGE_DATABASE}` ||
        url.username !== CHANGE_APP_ROLE || !url.password) throw new ProductChangeError('unavailable')
    return dsn
  } catch {
    throw new ProductChangeError('unavailable')
  }
}

const recordRow = ({ id, content }) => ({ ...content, id })

async function getRecord(client, id, lock = false) {
  const sql = lock
    ? 'SELECT id, content FROM workbench_changes.records WHERE id = $1 FOR UPDATE'
    : 'SELECT id, content FROM workbench_changes.records WHERE id = $1'
  const { rows } = await client.query(sql, [id])
  return rows[0] && recordRow(rows[0])
}

function checkedWrite(body) {
  const { action, id, revision, values, requestId } = body || {}
  if (!['create', 'correct', 'decide'].includes(action) || typeof requestId !== 'string' || !UUID.test(requestId) ||
      action !== 'create' && (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(revision) || revision < 1)) {
    throw new ProductChangeError('invalid')
  }
  return { action, id, revision, values, uploads: body.uploads, removeBasis: body.removeBasis, requestId: requestId.toLowerCase() }
}

export function createProductChangeStore({ readDsn = readConnection } = {}) {
  let pool
  let activeDsn
  async function withDatabase(run, write = false) {
    const dsn = await readDsn()
    if (dsn !== activeDsn || !pool) {
      const previous = pool
      pool = new pg.Pool({ connectionString: dsn, max: 4, connectionTimeoutMillis: 4000, allowExitOnIdle: true })
      pool.on('error', () => {
        process.stderr.write('workbench product changes: idle database connection failed\n')
      })
      activeDsn = dsn
      if (previous) previous.end().catch(() => {})
    }
    const client = await pool.connect()
    try {
      const { rows } = await client.query(
        'SELECT current_database() AS database, current_user AS role, name FROM workbench_changes.store_identity'
      )
      if (rows.length !== 1 || rows[0].database !== CHANGE_DATABASE || rows[0].role !== CHANGE_APP_ROLE ||
          rows[0].name !== STORE_IDENTITY) throw new ProductChangeError('unavailable')
      if (!write) return await run(client)
      await client.query('BEGIN')
      try {
        const result = await run(client)
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    } finally {
      client.release()
    }
  }

  async function persist(body, apply) {
    const { requestId, ...command } = body
    const { files, digest } = apply === applyProductChange
      ? await prepareChangeWrite(command)
      : { files: [], digest: DIGEST(command) }
    return withDatabase(async (client) => {
      const receipt = await client.query(
        'INSERT INTO workbench_changes.write_receipts (request_id, digest) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [requestId, digest]
      )
      if (!receipt.rowCount) {
        const { rows: [previous] } = await client.query(
          'SELECT digest, record_id FROM workbench_changes.write_receipts WHERE request_id = $1',
          [requestId]
        )
        if (previous.digest !== digest) throw new ProductChangeError('requestConflict')
        return getRecord(client, previous.record_id)
      }
      const previous = command.action === 'create' ? null : await getRecord(client, command.id, true)
      const { id, ...next } = apply(previous, command, new Date().toISOString(), files.map(({ info }) => info))
      const { rows: [saved] } = previous
        ? await client.query('UPDATE workbench_changes.records SET content = $1 WHERE id = $2 RETURNING id, content', [next, id])
        : await client.query('INSERT INTO workbench_changes.records (content) VALUES ($1) RETURNING id, content', [next])
      // openAsBlob 在每次读取前复核文件未变。逐件写入，失败由外层事务整体回滚。
      for (const { info, file } of files) {
        const bytes = Buffer.from(await file.arrayBuffer())
        try {
          await client.query(
            'INSERT INTO workbench_changes.files (id, record_id, name, media_type, body) VALUES ($1, $2, $3, $4, $5)',
            [info.id, saved.id, info.name, info.type, bytes]
          )
        } catch (error) {
          if (error.code === '42P01' || error.constraint === 'files_body_check') throw new ProductChangeError('fileStore')
          throw error
        }
      }
      await client.query(
        'UPDATE workbench_changes.write_receipts SET record_id = $1 WHERE request_id = $2',
        [saved.id, requestId]
      )
      return recordRow(saved)
    }, true)
  }

  return {
    checkIdentity: () => withDatabase(() => true),
    list: () => withDatabase(async (client) => {
      const { rows } = await client.query('SELECT id, content FROM workbench_changes.records ORDER BY id DESC')
      return rows.map(recordRow)
    }),
    get: (id) => withDatabase((client) => getRecord(client, id)),
    file: (id) => withDatabase(async (client) => {
      if (!UUID.test(id)) throw new ProductChangeError('invalid')
      const { rows } = await client.query('SELECT name, media_type AS type, body FROM workbench_changes.files WHERE id = $1', [id])
      return rows[0]
    }),
    save(body, { filePatch = false } = {}) {
      const command = checkedWrite(body)
      if (filePatch) command.filePatch = true
      return persist(command, applyProductChange)
    },
    // 验证与验收由本机受控入口提供。浏览器的保存协议只允许需求编辑。
    appendEvidence(body) {
      if (!['verify', 'accept'].includes(body.action)) throw new ProductChangeError('invalid')
      checkedWrite({ ...body, action: 'correct' })
      return persist(body, appendChangeEvidence)
    },
    importLegacy(records) {
      if (!Array.isArray(records) || !records.length) throw new ProductChangeError('legacyImport')
      const normalized = records.map(normalizeLegacyProductChange)
      if (new Set(normalized.map(({ id }) => id)).size !== normalized.length) throw new ProductChangeError('legacyImport')
      return withDatabase(async (client) => {
        let imported = 0
        for (const legacy of normalized) {
          const { id: legacyId, ...content } = legacy
          const result = await client.query(
            'INSERT INTO workbench_changes.records (content, imported_digest) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [content, DIGEST({ legacyId, content })]
          )
          imported += result.rowCount
        }
        return { imported, alreadyPresent: normalized.length - imported }
      }, true)
    },
    async close() {
      if (pool) await pool.end()
      pool = undefined
    },
  }
}
