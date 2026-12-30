import React from 'react'
import { Button } from 'antd'
import {
  AppstoreOutlined, CalendarOutlined, DesktopOutlined, EyeOutlined,
  FileTextOutlined, InboxOutlined, InfoCircleOutlined, RightOutlined,
  LogoutOutlined, SafetyCertificateOutlined, ShopOutlined,
  ShoppingCartOutlined, SolutionOutlined, ToolOutlined, WalletOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import { useERPTheme } from '@/common/theme/erpTheme'
import { ERP_THEME_MODE_LABELS } from '@/common/theme/erpThemeMode.mjs'
import { MobileAccountActions, MobileAccountProfile, MobileLoginPhone, MobileLoginDevices } from './MobileAccountPages.jsx'
import MobileSystemInfo from './MobileSystemInfo.jsx'
import ERPThemeToggle, { ERPAppearanceIcon } from '@/common/components/theme/ERPThemeToggle'
import AccountIdentity from '../../components/AccountIdentity.jsx'
import { AccountPasswordForm } from '../../components/AccountPasswordModal.jsx'
import BusinessModal from '../../components/business-list/BusinessModal.jsx'
import { MOBILE_ALL_ROLES_KEY } from '../../utils/mobileRolePermissions.mjs'
import MobileMenuItem from '@/common/components/navigation/MobileMenuItem.jsx'
import MobilePicker from '@/common/components/navigation/MobilePicker.jsx'
import MobileSubPage from './MobileSubPage.jsx'
import '../mobileMine.css'

const roleIcons = {
  [MOBILE_ALL_ROLES_KEY]: AppstoreOutlined,
  boss: SolutionOutlined,
  sales: FileTextOutlined,
  purchase: ShoppingCartOutlined,
  production: ShopOutlined,
  warehouse: InboxOutlined,
  finance: WalletOutlined,
  pmc: CalendarOutlined,
  quality: SafetyCertificateOutlined,
  engineering: ToolOutlined,
}

function renderRoleIcon({ value }) {
  const Icon = roleIcons[value] || AppstoreOutlined
  return <Icon aria-hidden="true" />
}

const pageTitles = {
  account: '账号与安全',
  phone: '登录手机号',
  devices: '登录设备',
  display: '显示设置',
  password: '修改密码',
  about: '关于系统',
}

export function MobileMinePage({ navigation, identity, adminProfile, logins, handleLogout }) {
  const props = {
    backLabel: `返回${pageTitles[navigation.parent] || '我的'}`,
    title: pageTitles[navigation.page],
    onBack: navigation.back,
    detailRef: navigation.detailRef,
  }
  if (navigation.page === 'password') {
    return (
      <AccountPasswordForm busyRef={navigation.busy} onReauthenticate={handleLogout}>
        {({ fields, saving, submit }) => (
          <MobileSubPage {...props} busy={saving}>
            <div className="mobile-mine-card mobile-password-form">
              {fields}
              <Button className="erp-icon-action" icon={recordActionIcons.resetPassword} type="primary" block size="large" onClick={submit} loading={saving}>修改并重新登录</Button>
            </div>
          </MobileSubPage>
        )}
      </AccountPasswordForm>
    )
  }
  const content = {
    display: <div className="mobile-task-display-settings"><ERPThemeToggle variant="settings" /></div>,
    account: <MobileAccountProfile adminProfile={adminProfile} navigation={navigation} logins={logins} />,
    phone: <MobileLoginPhone adminProfile={adminProfile} />,
    devices: <MobileLoginDevices navigation={navigation} logins={logins} />,
    about: <MobileSystemInfo identity={identity} />,
  }
  return (
    <MobileSubPage {...props} busy={navigation.view === 'revoke' || logins.saving}>
      <div className="mobile-mine-detail">{content[navigation.page]}</div>
    </MobileSubPage>
  )
}

export default function MobileMinePanel({
  navigation, adminProfile, logins, activeRoleKey, mobileRoleOptions, handleSwitchMobileRole,
  canEnterDesktop, handleSwitchEntry, handleOpenLegalNotice, handleLogout, loggingOut, identity,
}) {
  const { themeMode, accent, appearanceSaveError } = useERPTheme()
  const { open, view, back } = navigation
  const canReview = adminProfile?.is_super_admin === true && mobileRoleOptions?.length > 0
  const warning = ['warning', 'error'].includes(identity.status.tone)
  const exit = view === 'logout'
  return (
    <section className="mobile-mine-panel" ref={navigation.panelRef}>
      <section className="mobile-mine-card mobile-mine-actions">
        <button className="mobile-mine-profile" data-mine-link="account" type="button" onClick={open('account')}>
          <AccountIdentity profile={adminProfile} />
          <span>资料 <RightOutlined aria-hidden="true" /></span>
        </button>
        {canReview && (
          <section className="mobile-mine-scope" aria-label="管理员查看范围">
            <MobileMenuItem
              ref={navigation.roleTrigger}
              label="任务查看范围"
              icon={<EyeOutlined aria-hidden="true" />}
              summary={<strong>{mobileRoleOptions.find((item) => item.value === activeRoleKey)?.label}</strong>}
              aria-haspopup="dialog"
              aria-expanded={view === 'roles'}
              onClick={open('roles')}
            />
            <MobilePicker
              title={<span>任务查看范围<small className="mobile-mine-scope-hint">所属岗位和办理权限保持不变。<br />底栏显示所选范围的待办数。</small></span>}
              focusTriggerAfterClose={false}
              open={view === 'roles'}
              value={activeRoleKey}
              options={mobileRoleOptions}
              optionIcon={renderRoleIcon}
              onChange={(key) => handleSwitchMobileRole(key, { replace: true })}
              onClose={back}
            />
          </section>
        )}
      </section>
      <MobileAccountActions adminProfile={adminProfile} navigation={navigation} logins={logins} />
      <section className="mobile-mine-card mobile-mine-actions" aria-label="个人设置">
        <MobileMenuItem
          icon={<ERPAppearanceIcon />}
          label="显示设置"
          data-mine-link="display"
          warning={Boolean(appearanceSaveError)}
          summary={appearanceSaveError ? '保存失败，需重试' : (
            <><i className="mobile-mine-accent" aria-hidden="true" />{ERP_THEME_MODE_LABELS[themeMode]} · {accent.label}</>
          )}
          onClick={open('display')}
        />
        <MobileMenuItem
          data-testid="mobile-privacy-rules-entry"
          label="隐私与使用规则"
          icon={<SafetyCertificateOutlined aria-hidden="true" />}
          onClick={handleOpenLegalNotice}
        />
        <MobileMenuItem
          label="关于系统"
          data-mine-link="about"
          icon={<InfoCircleOutlined aria-hidden="true" />}
          summary={warning || identity.loading ? identity.status.label : null}
          warning={warning}
          onClick={open('about')}
        />
      </section>
      <section className="mobile-mine-card mobile-mine-actions" aria-label="登录与工作入口">
        {canEnterDesktop && (
          <MobileMenuItem
            data-testid="mobile-role-work-entry-switch"
            icon={<DesktopOutlined aria-hidden="true" />}
            label="切换至电脑版"
            onClick={open('desktop')}
          />
        )}
        <MobileMenuItem
          data-testid="mobile-role-logout-button"
          danger
          icon={<LogoutOutlined aria-hidden="true" />}
          label={loggingOut ? '退出中' : '退出登录'}
          onClick={open('logout')}
          disabled={loggingOut}
        />
      </section>
      {(exit || (canEnterDesktop && view === 'desktop')) && (
        <BusinessModal
          open
          size="confirm"
          title={exit ? '退出登录？' : '切换至电脑版？'}
          onCancel={back}
          okText={exit ? '退出登录' : '切换'}
          okButtonProps={{ danger: exit, icon: exit ? recordActionIcons.logout : recordActionIcons.transfer }}
          confirmLoading={loggingOut}
          onOk={exit ? () => navigation.confirmLogout(handleLogout) : handleSwitchEntry}
          cancelButtonProps={{ disabled: loggingOut, icon: recordActionIcons.close }}
          maskClosable={!loggingOut}
          keyboard={!loggingOut}
          closable={!loggingOut}
        >
          {exit ? '退出后需重新登录才能继续办理任务。' : '将在当前设备上打开电脑版，保留登录状态。'}
        </BusinessModal>
      )}
    </section>
  )
}
