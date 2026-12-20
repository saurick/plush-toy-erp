import React from 'react'
import { Button } from 'antd'
import {
  AppstoreOutlined, CalendarOutlined, DesktopOutlined, EyeOutlined,
  FileTextOutlined, InboxOutlined, InfoCircleOutlined, KeyOutlined,
  LogoutOutlined, ReloadOutlined, SafetyCertificateOutlined, ShopOutlined,
  ShoppingCartOutlined, SolutionOutlined, ToolOutlined, WalletOutlined,
} from '@ant-design/icons'
import { useERPTheme } from '@/common/theme/erpTheme'
import { ERP_THEME_MODE_LABELS } from '@/common/theme/erpThemeMode.mjs'
import { formatBuildCode } from '@/common/runtime/buildIdentity.mjs'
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

function MobileSystemInfo({ identity: { status, web, retry, loading } }) {
  return (
    <div className="mobile-mine-card" data-testid="mobile-system-version-card">
      <dl className="mobile-mine-facts">
        <div>
          <dt>系统版本</dt>
          <dd data-testid="mobile-system-version-value">{status.systemVersion}</dd>
        </div>
        <div>
          <dt>构建号</dt>
          <dd>{formatBuildCode(web)}</dd>
        </div>
      </dl>
      <p className="mobile-mine-version" role="status" data-testid="mobile-system-version-status">
        {status.label}
      </p>
      {status.key === 'unavailable' && (
        <Button block icon={<ReloadOutlined />} onClick={retry} loading={loading}>重新核对版本</Button>
      )}
    </div>
  )
}

export function MobileMinePage({ navigation, identity }) {
  const props = { backLabel: '返回我的', onBack: navigation.back }
  if (navigation.page === 'password') {
    return (
      <AccountPasswordForm busyRef={navigation.busy}>
        {({ fields, saving, submit }) => (
          <MobileSubPage {...props} title="修改密码" busy={saving}>
            <div className="mobile-mine-card mobile-password-form">
              {fields}
              <Button type="primary" block size="large" onClick={submit} loading={saving}>修改并重新登录</Button>
            </div>
          </MobileSubPage>
        )}
      </AccountPasswordForm>
    )
  }
  const display = navigation.page === 'display'
  return (
    <MobileSubPage {...props} title={display ? '显示设置' : '关于系统'}>
      {display ? (
        <div className="mobile-task-display-settings">
          <ERPThemeToggle variant="settings" />
        </div>
      ) : <MobileSystemInfo identity={identity} />}
    </MobileSubPage>
  )
}

export default function MobileMinePanel({
  navigation, adminProfile, activeRoleKey, mobileRoleOptions, handleSwitchMobileRole,
  canEnterDesktop, handleSwitchEntry, handleOpenLegalNotice, handleLogout, loggingOut, identity,
}) {
  const { themeMode, accent, appearanceSaveError } = useERPTheme()
  const { open, view, back } = navigation
  const canReview = adminProfile?.is_super_admin === true && mobileRoleOptions?.length > 0
  const warning = ['warning', 'error'].includes(identity.status.tone)
  const exit = view === 'logout'
  return (
    <section className="mobile-mine-panel">
      <section className="mobile-mine-card">
        <AccountIdentity profile={adminProfile} />
      </section>
      {canReview && (
        <section className="mobile-mine-card mobile-mine-actions" aria-label="管理员查看范围">
          <MobileMenuItem
            label="查看岗位"
            icon={<EyeOutlined aria-hidden="true" />}
            summary={mobileRoleOptions.find((item) => item.value === activeRoleKey)?.label}
            aria-haspopup="dialog"
            aria-expanded={view === 'roles'}
            onClick={open('roles')}
          />
          <MobilePicker
            title="查看岗位"
            open={view === 'roles'}
            value={activeRoleKey}
            options={mobileRoleOptions}
            optionIcon={renderRoleIcon}
            onChange={(key) => handleSwitchMobileRole(key, { replace: true })}
            onClose={back}
          />
        </section>
      )}
      <section className="mobile-mine-card mobile-mine-actions" aria-label="个人设置">
        <MobileMenuItem
          icon={<ERPAppearanceIcon />}
          label="显示设置"
          warning={Boolean(appearanceSaveError)}
          summary={appearanceSaveError ? '保存失败，需重试' : (
            <><i className="mobile-mine-accent" aria-hidden="true" />{ERP_THEME_MODE_LABELS[themeMode]} · {accent.label}</>
          )}
          onClick={open('display')}
        />
        <MobileMenuItem label="修改密码" icon={<KeyOutlined aria-hidden="true" />} onClick={open('password')} />
        <MobileMenuItem
          data-testid="mobile-privacy-rules-entry"
          label="隐私与使用规则"
          icon={<SafetyCertificateOutlined aria-hidden="true" />}
          onClick={handleOpenLegalNotice}
        />
        <MobileMenuItem
          label="关于系统"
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
          okButtonProps={{ danger: exit }}
          confirmLoading={loggingOut}
          onOk={exit ? () => navigation.confirmLogout(handleLogout) : handleSwitchEntry}
          cancelButtonProps={{ disabled: loggingOut }}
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
