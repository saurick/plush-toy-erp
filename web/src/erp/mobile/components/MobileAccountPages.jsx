import React from 'react'
import { Alert, Button } from 'antd'
import {
  DesktopOutlined, GlobalOutlined, KeyOutlined, MobileOutlined, ReloadOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import MobileMenuItem from '@/common/components/navigation/MobileMenuItem.jsx'
import AccountIdentity from '../../components/AccountIdentity.jsx'
import BusinessModal from '../../components/business-list/BusinessModal.jsx'
import { formatUnixDateTime } from '../../utils/masterDataOrderView.mjs'
import { loginCountSummary, loginPhoneSummary } from '../utils/mobileAccount.mjs'

export function MobileAccountActions({ adminProfile, navigation, logins }) {
  return (
    <section className="mobile-mine-card mobile-mine-actions" aria-label="账号安全">
      <MobileMenuItem
        label="登录手机号"
        icon={<MobileOutlined aria-hidden="true" />}
        data-mine-link="phone"
        summary={loginPhoneSummary(adminProfile?.phone)}
        warning={adminProfile?.phone === ''}
        onClick={navigation.open('phone')}
      />
      <MobileMenuItem
        label="修改密码"
        icon={<KeyOutlined aria-hidden="true" />}
        data-mine-link="password"
        onClick={navigation.open('password')}
      />
      <MobileMenuItem
        label="登录设备"
        icon={<DesktopOutlined aria-hidden="true" />}
        data-mine-link="devices"
        summary={loginCountSummary(logins)}
        warning={Boolean(logins.error)}
        onClick={navigation.open('devices')}
      />
    </section>
  )
}

export function MobileAccountProfile({ adminProfile, navigation, logins }) {
  return (
    <>
      <section className="mobile-mine-card mobile-account-details">
        <AccountIdentity profile={adminProfile} />
        <div className="mobile-account-fact">
          <span>账号最近登录</span>
          <strong>{formatUnixDateTime(adminProfile?.last_login_at, {
            emptyText: adminProfile?.last_login_at === 0 ? '暂无记录' : '暂未获取',
          })}
          </strong>
        </div>
      </section>
      <MobileAccountActions {...{ adminProfile, navigation, logins }} />
      <p className="mobile-account-note">如需更正姓名、手机号或所属岗位，请联系管理员。</p>
    </>
  )
}

export function MobileLoginPhone({ adminProfile }) {
  const phone = loginPhoneSummary(adminProfile?.phone)
  const instruction = phone === '未绑定'
    ? '请联系管理员核对账号并绑定手机号。绑定前可继续使用账号和密码登录。'
    : phone === '暂未获取'
      ? '暂未获取有效的手机号信息，请稍后重新查看或联系管理员核对。'
      : '如需换号，请联系管理员核对账号并更新登录手机号。'
  return (
    <>
      <section className="mobile-mine-card mobile-account-details">
        <div className="mobile-login-client"><MobileOutlined aria-hidden="true" /><strong>{phone}</strong></div>
        <p>{instruction}</p>
        <div className="mobile-account-fact"><span>登录账号</span><strong>{adminProfile?.username}</strong></div>
      </section>
      <p className="mobile-account-note">不要向他人提供登录密码或短信验证码。</p>
    </>
  )
}

function LoginRecord({ session }) {
  const label = session.client_label
  const Icon = /^(iPhone|iPad|Android)/u.test(label) ? MobileOutlined
    : /^(Windows|Mac|Linux)/u.test(label) ? DesktopOutlined : GlobalOutlined
  return (
    <div className="mobile-login-client">
      <Icon aria-hidden="true" />
      <div>
        <strong>{label || '设备信息未记录'}</strong>
        <p>{formatUnixDateTime(session.issued_at)} 登录</p>
      </div>
      {session.current && <span>本次登录</span>}
    </div>
  )
}

export function MobileLoginDevices({ navigation, logins }) {
  const { sessions, verified, error, loading, refresh, saving, outcome } = logins
  const confirm = async () => {
    if (navigation.busy.current) return
    navigation.busy.current = true
    let current
    try {
      current = await logins.revoke()
    } finally {
      navigation.busy.current = false
    }
    if (current) navigation.back()
  }
  return (
    <>
      {outcome && <Alert type={outcome.warning ? 'warning' : 'success'} message={outcome.message} showIcon />}
      {loading && <p role="status" className="mobile-account-note">{sessions ? '正在核对登录设备…' : '正在读取登录设备…'}</p>}
      {error && <Alert type="error" showIcon message={error} />}
      {sessions && <p className="mobile-account-note">{!verified && '上次核对结果，'}{sessions.length} 个有效登录，同一设备可有多个登录。发现陌生登录时，建议退出其他登录并修改密码。</p>}
      <Button block icon={<ReloadOutlined aria-hidden="true" />} aria-disabled={saving || loading} onClick={() => { if (!saving && !loading) refresh() }}>重新核对登录</Button>
      {sessions?.length > 1 && (
        <Button className="erp-icon-action" icon={recordActionIcons.logout} block danger disabled={!verified} loading={saving} onClick={navigation.open('revoke')}>退出其他设备</Button>
      )}
      {sessions && (
        <section className="mobile-mine-card mobile-account-details">
          {sessions.map((session, i) => <LoginRecord session={session} key={i} />)}
        </section>
      )}
      {navigation.view === 'revoke' && (
        <BusinessModal
          open
          size="confirm"
          title="退出其他设备？"
          onCancel={navigation.back}
          confirmLoading={saving}
          okText="确认退出"
          onOk={confirm}
          cancelButtonProps={{ icon: recordActionIcons.close }}
          okButtonProps={{ icon: recordActionIcons.logout, danger: true, disabled: !verified || !(sessions?.length > 1) }}
        >
          除本次登录外，此账号的其他有效登录都将退出，包括同一设备的其他浏览器。
        </BusinessModal>
      )}
    </>
  )
}
