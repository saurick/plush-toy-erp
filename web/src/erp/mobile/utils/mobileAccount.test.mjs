import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../../scripts/test/rpcApiTestHarness.mjs'
import { auditSources, getAuditActionOptions } from '../../utils/auditActionFilters.mjs'
import { auditResultFields } from '../../utils/auditEvidence.mjs'
import { isMutationResultUnknown } from '../../utils/mutationAttempt.mjs'
import { accountFeedbackText, loginCountSummary, loginPhoneSummary } from './mobileAccount.mjs'

registerJSXTestLoader()
const { listMySessions, revokeOtherSessions } = await import('../../../common/api/accountSessions.mjs')

test('本人资料仅展示脱敏号码，清空、缺值和异常不混用', () => {
  assert.equal(loginPhoneSummary('+86 138-0000-2680'), '138 **** 2680')
  assert.equal(loginPhoneSummary(''), '未绑定')
  for (const raw of [undefined, null, 'abc', '***', '123', 13800002680]) {
    assert.equal(loginPhoneSummary(raw), '暂未获取')
  }
  assert.equal(accountFeedbackText('  页面卡住  ', '版本信息'), '问题描述\n页面卡住\n\n版本信息')
  assert.equal(accountFeedbackText(' ', '版本信息'), '版本信息')
})

test('登录列表只接受本次登录在首位的有效结构，失败不能误报为单设备', async (t) => {
  const reply = mockRpc(t)
  const me = { current: true, issued_at: 1798248000, client_label: 'Mac · Chrome' }
  const other = { ...me, current: false, client_label: '' }
  for (const sessions of [[], [other], [me, me], [me, null], [{ ...me, issued_at: 0 }], [{ ...me, client_label: null }]]) {
    reply(() => ({ data: { sessions } }))
    await assert.rejects(listMySessions(), (e) => e.isInvalidResponse)
  }
  reply((method, params) => {
    assert.equal(method, 'list_my_sessions')
    assert.deepEqual(params, {})
    return { data: { sessions: [me, other] } }
  })
  assert.equal(loginCountSummary({ sessions: await listMySessions() }), '2 个登录')
  assert.equal(loginCountSummary({ sessions: [me] }), '仅本次登录')
  assert.equal(loginCountSummary({ error: '离线' }), '暂未获取')
  assert.equal(loginCountSummary({ loading: true }), '正在读取')
})

test('退出其他登录只接受非负整数回执，不提交账号和会话标识，不自动重发', async (t) => {
  const reply = mockRpc(t)
  const requests = []
  for (const value of [1, 0, '1', -1, 0.5, null, undefined]) {
    reply((method, params) => {
      requests.push(method)
      assert.equal(method, 'revoke_other_sessions')
      assert.deepEqual(params, {})
      return { data: { revoked_session_count: value } }
    })
    if (value === 1 || value === 0) assert.equal(await revokeOtherSessions(), value)
    else await assert.rejects(revokeOtherSessions(), (e) => e.isInvalidResponse)
  }
  assert.equal(requests.length, 7)
  for (const httpStatus of [408, 502, 504]) assert.equal(isMutationResultUnknown({ httpStatus }), true)
})

test('系统管理可以按退出其他登录筛选并核对实际失效数量', () => {
  const key = 'admin_user.sessions.revoke_others'
  assert.equal(auditSources.admin_manage.actions[key].risk, 'warning')
  assert.ok(getAuditActionOptions('admin_manage').some((item) => item.value === key && item.label === '退出其他登录'))
  const fields = auditResultFields({ source: 'admin_manage', event_key: key, payload: { after: { revoked_session_count: 2 } } })
  assert.ok(fields.some(([label, value]) => label === '失效登录' && value === '2 个'))
})
