import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { assertManagedRuntime, databaseLogRecord, workbenchLogTone } from './productChangeDbCli.mjs'
import { productChangeRuntimeFile } from './devProductChangeDatabase.mjs'

test('专用库与应用共用运行凭据路径，拒绝未知覆盖、漂移、公开文件和符号链接', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-workbench-dsn-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const managed = productChangeRuntimeFile({ PLUSH_WORKBENCH_CHANGE_STATE_DIR: root })
  const override = productChangeRuntimeFile({ PLUSH_WORKBENCH_CHANGE_DSN_FILE: path.join(root, 'override') })
  assert.equal(managed, path.join(root, 'runtime.dsn'))
  assert.doesNotThrow(() => assertManagedRuntime(managed, 'first', managed))
  assert.throws(() => assertManagedRuntime(override, 'first', managed), /不存在/u)
  writeFileSync(managed, 'old-private', { mode: 0o600 })
  assert.throws(() => assertManagedRuntime(managed, 'new-private', managed), (error) => {
    assert.doesNotMatch(error.message, /old-private|new-private/u)
    return true
  })
  assert.doesNotThrow(() => assertManagedRuntime(managed, 'old-private', managed))
  symlinkSync(managed, override)
  assert.throws(() => assertManagedRuntime(override, 'old-private', managed), /权限/u)
  rmSync(override)
  writeFileSync(override, 'old-private', { mode: 0o600 })
  assert.doesNotThrow(() => assertManagedRuntime(override, 'old-private', managed))
  // 创建时的模式会受 Runner 的 umask 收紧，显式改变模拟文件的访问权限。
  chmodSync(override, 0o644)
  assert.throws(() => assertManagedRuntime(override, 'old-private', managed), /权限/u)
})

test('数据库隐藏例行检查点，保留有操作价值的消息与完整查看入口', () => {
  const prefix = '2026-12-26 05:50:05.333 UTC [29] '
  for (const text of ['LOG:  checkpoint starting: time', 'LOG:  checkpoint complete: wrote 12 buffers (0.0%)']) {
    assert.equal(workbenchLogTone(prefix + text), null)
    assert.equal(workbenchLogTone(prefix + text, true), 'muted')
  }
  for (const text of ['LOG:  checkpoint starting: shutdown', 'LOG:  recovery complete', 'HINT:  increase space', 'DETAIL:  checkpoint failed', 'docker unavailable']) {
    assert.equal(workbenchLogTone(prefix + text), 'muted')
  }
  assert.equal(workbenchLogTone(`${prefix}WARNING:  checkpoint starting: time`), 'warning')
  for (const type of ['ERROR', 'FATAL', 'PANIC']) assert.equal(workbenchLogTone(`${prefix}${type}:  checkpoint failed`), 'error')
})

test('数据库记录沿用 Docker 时间，分级可检索，不包含 SQL 和失败行', () => {
  const prefix = '2026-12-26T07:30:15.912345678Z 2026-12-26 07:30:15.912 UTC [29] '
  const record = databaseLogRecord(`${prefix}ERROR:  disk full`)
  assert.equal(record.ts, '2026-12-26T07:30:15.912345678Z')
  assert.equal(record.pid, 29)
  assert.equal(record.level, 'ERROR')
  assert.equal(record.msg, 'disk full')
  for (const field of ['STATEMENT', 'DETAIL', 'CONTEXT']) {
    assert.equal(databaseLogRecord(`${prefix}${field}:  private value`).msg, '<redacted>')
  }
  assert.equal(databaseLogRecord(`${prefix}PANIC:  failed`).level, 'FATAL')
  assert.equal(databaseLogRecord('WARNING:  timeout').ts, null)
})

test('只读数据库视图不透传查询、续行或含用户输入的错误正文', () => {
  for (const line of [
    'QUERY: SELECT private-value', '    SELECT private-value',
    'ERROR: invalid input syntax for type integer: "private-value"',
    'CONTEXT:  private-value', 'DETAIL: Failing row: private-value',
  ]) assert.doesNotMatch(databaseLogRecord(line).msg, /private-value/u)
})
