import { lstatSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export class VerificationRoundError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function createVerificationRoundStore(root) {
  let database
  function db() {
    if (database) return database
    const output = path.join(root, 'output')
    const directory = path.join(output, 'dev-workbench')
    const file = path.join(directory, 'verification-rounds.sqlite')
    const outputInfo = lstatSync(output, { throwIfNoEntry: false })
    const directoryInfo = outputInfo?.isDirectory() && lstatSync(directory, { throwIfNoEntry: false })
    if (!outputInfo || directoryInfo === undefined) return null
    if (!directoryInfo?.isDirectory()) throw new VerificationRoundError('历史记录目录不可用', 503)
    const fileInfo = lstatSync(file, { throwIfNoEntry: false })
    if (!fileInfo) return null
    if (!fileInfo.isFile()) throw new VerificationRoundError('历史记录文件不可用', 503)
    database = new DatabaseSync(file, { readOnly: true })
    return database
  }

  return {
    list() {
      return db()?.prepare(
        `SELECT id, json_extract(content, '$.title') AS title,
          json_extract(content, '$.customer') AS customer, json_extract(content, '$.createdAt') AS createdAt
          FROM rounds ORDER BY rowid DESC`
      ).all() || []
    },
    read(id) {
      const row = db()?.prepare('SELECT content FROM rounds WHERE id = ?').get(id)
      return row ? JSON.parse(row.content) : null
    },
    close() {
      database?.close()
      database = undefined
    },
  }
}
