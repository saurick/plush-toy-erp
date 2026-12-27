import assert from 'node:assert/strict'
import test from 'node:test'

import { RpcErrorCode } from '../../common/consts/errorCodes.js'
import {
  getAdminProfileSyncErrorAction,
  getProfileSyncFailure,
  isTransientProfileSyncError,
  loadProfileSyncReadWithRetry,
} from './adminProfileSync.mjs'

test('adminProfileSync: 当前管理员会话不可用时要求重新登录', () => {
  for (const code of [
    RpcErrorCode.HTTP_UNAUTHORIZED,
    RpcErrorCode.ADMIN_REQUIRED,
    RpcErrorCode.ADMIN_DISABLED,
    RpcErrorCode.ADMIN_NOT_FOUND,
    RpcErrorCode.AUTH_CURRENT_USER_FAILED,
  ]) {
    assert.equal(getAdminProfileSyncErrorAction({ code }), 'reauth')
  }
})

test('adminProfileSync: 有缓存 profile 时后台同步失败走静默失败关闭分支', () => {
  assert.equal(
    getAdminProfileSyncErrorAction(
      { code: RpcErrorCode.INTERNAL },
      { hasCachedProfile: true }
    ),
    'keep_cached'
  )
  assert.equal(
    getAdminProfileSyncErrorAction(
      { isNetworkError: true },
      { hasCachedProfile: true }
    ),
    'keep_cached'
  )
})

test('adminProfileSync: 断连与权限及配置异常分别展示，登录失效不重试', () => {
  for (const error of [
    { isNetworkError: true },
    { httpStatus: 503 },
    { code: RpcErrorCode.INTERNAL },
  ]) {
    assert.equal(getProfileSyncFailure(error).kind, 'service')
  }
  assert.equal(
    getProfileSyncFailure({ code: RpcErrorCode.PERMISSION_DENIED }).kind,
    'permission'
  )
  assert.equal(
    getProfileSyncFailure({ httpStatus: 403, isInvalidResponse: true }).kind,
    'permission'
  )
  assert.equal(getProfileSyncFailure().kind, 'configuration')
  for (const error of [
    { code: RpcErrorCode.AUTH_EXPIRED },
    { code: RpcErrorCode.AUTH_INVALID },
    { httpStatus: 401 },
  ]) {
    assert.equal(
      getAdminProfileSyncErrorAction(error, { hasCachedProfile: true }),
      'reauth'
    )
    assert.equal(isTransientProfileSyncError(error), false)
  }
})

test('adminProfileSync: 没有缓存 profile 时普通失败最多提示一次', () => {
  assert.equal(
    getAdminProfileSyncErrorAction(
      { code: RpcErrorCode.INTERNAL },
      { hasCachedProfile: false, alreadyNotified: false }
    ),
    'notify'
  )
  assert.equal(
    getAdminProfileSyncErrorAction(
      { code: RpcErrorCode.INTERNAL },
      { hasCachedProfile: false, alreadyNotified: true }
    ),
    'silent'
  )
})

test('adminProfileSync: 首次只读同步仅重试瞬时错误并保持最终结果', async () => {
  const waits = []
  let attempts = 0
  const result = await loadProfileSyncReadWithRetry(
    async () => {
      attempts += 1
      if (attempts === 1) {
        throw Object.assign(new Error('network'), { isNetworkError: true })
      }
      if (attempts === 2) {
        throw Object.assign(new Error('invalid proxy response'), {
          isInvalidResponse: true,
          httpStatus: 200,
        })
      }
      return { customerKey: 'yoyoosun' }
    },
    {
      retryDelaysMs: [200, 600],
      wait: async (delayMs) => {
        waits.push(delayMs)
      },
    }
  )

  assert.deepEqual(result, { customerKey: 'yoyoosun' })
  assert.equal(attempts, 3)
  assert.deepEqual(waits, [200, 600])
})

test('adminProfileSync: 权限和未激活等业务错误不由首次同步重试掩盖', async () => {
  for (const error of [
    Object.assign(new Error('permission denied'), {
      code: RpcErrorCode.PERMISSION_DENIED,
      httpStatus: 500,
    }),
    Object.assign(new Error('auth required'), {
      code: RpcErrorCode.AUTH_REQUIRED,
      isInvalidResponse: true,
      httpStatus: 401,
    }),
    Object.assign(new Error('aborted'), {
      isAbortError: true,
      isNetworkError: true,
    }),
  ]) {
    let attempts = 0
    await assert.rejects(
      loadProfileSyncReadWithRetry(
        async () => {
          attempts += 1
          throw error
        },
        { retryDelaysMs: [0, 0], wait: async () => {} }
      ),
      (actual) => actual === error
    )
    assert.equal(attempts, 1)
    assert.equal(isTransientProfileSyncError(error), false)
  }
})

test('profile retry stops before reading under a different session', async () => {
  let current = true
  let reads = 0
  await assert.rejects(
    loadProfileSyncReadWithRetry(
      async () => {
        reads += 1
        throw Object.assign(new Error('offline'), { isNetworkError: true })
      },
      {
        isCurrent: () => current,
        retryDelaysMs: [0],
        wait: async () => {
          current = false
        },
      }
    ),
    (error) => error.isAbortError === true
  )
  assert.equal(reads, 1)
})
