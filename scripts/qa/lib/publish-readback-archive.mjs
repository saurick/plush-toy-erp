import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

export async function publishReadbackArchive(root, batch, files) {
  const parent = path.join(root, 'output', 'qa', 'business-chain-audit')
  const destination = path.join(parent, batch)
  await mkdir(parent, { recursive: true })
  await assert.rejects(stat(destination), { code: 'ENOENT' }, '保留已归档的同名批次')
  const staging = await mkdtemp(path.join(parent, '.readback-'))
  try {
    for (const [name, bytes] of files) {
      const file = path.join(staging, name)
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, bytes)
    }
    const entries = [...files].map(([name, bytes]) => ({ path: name, bytes: bytes.length, sha256: digest(bytes) }))
    await writeFile(path.join(staging, 'artifact-manifest.json'), `${JSON.stringify({ files: entries }, null, 2)}\n`)
    await rename(staging, destination)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  return destination
}
