import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ADMIN_PASSWORD_MAX_BYTES,
  ADMIN_PASSWORD_MAX_CHARACTERS,
  ADMIN_PASSWORD_MIN_CHARACTERS,
  generateAdminPassword,
  getAdminPasswordPolicyError,
} from './adminPasswordPolicy.mjs'

test('临时密码用随机字节生成，符合正式密码策略并可再次生成', () => {
  const first = generateAdminPassword()
  assert.ok(/^[A-Za-z0-9_-]{20}$/u.test(first))
  assert.equal(getAdminPasswordPolicyError(first), '')
  assert.ok(first !== generateAdminPassword())
})

test('adminPasswordPolicy: 与后端 8 到 20 位和 bcrypt 字节上限一致', () => {
  assert.equal(ADMIN_PASSWORD_MIN_CHARACTERS, 8)
  assert.equal(ADMIN_PASSWORD_MAX_CHARACTERS, 20)
  assert.equal(ADMIN_PASSWORD_MAX_BYTES, 72)
  assert.match(getAdminPasswordPolicyError('1234567'), /8 到 20 位/u)
  assert.equal(getAdminPasswordPolicyError('12345678'), '')
  assert.equal(getAdminPasswordPolicyError('毛绒玩具权限管理安全密码'), '')
  assert.equal(
    getAdminPasswordPolicyError('毛'.repeat(25)),
    '密码应为 8 到 20 位'
  )
  assert.equal(getAdminPasswordPolicyError('🧸'.repeat(8)), '')
})

test('adminPasswordPolicy: Unicode characters and UTF-8 bytes have independent boundaries', () => {
  assert.equal(getAdminPasswordPolicyError('a'.repeat(20)), '')
  assert.match(getAdminPasswordPolicyError('a'.repeat(21)), /8 到 20 位/u)
  assert.equal(getAdminPasswordPolicyError('🧸'.repeat(18)), '')
  assert.equal(getAdminPasswordPolicyError('🧸'.repeat(19)), '密码过长，请减少字符后重试')
  assert.equal(getAdminPasswordPolicyError('🧸'.repeat(20)), '密码过长，请减少字符后重试')
  assert.match(getAdminPasswordPolicyError('🧸'.repeat(7)), /8 到 20 位/u)
})
