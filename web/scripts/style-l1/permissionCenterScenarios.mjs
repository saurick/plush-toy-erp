import { setERPFormDisplay } from './themeAssertions.mjs'
import { confirmRoleSettings } from './permissionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'
import { PermissionCode } from '../../src/common/consts/permissions.generated.mjs'
import { BUSINESS_PAGE_SIZE_OPTIONS, DEFAULT_BUSINESS_PAGE_SIZE } from '../../src/erp/utils/businessPagination.mjs'
import {
  assertBusinessFormPage,
  closeBusinessFormPage,
} from './businessFormPageAssertions.mjs'
import { createPermissionUnifiedScenarios } from './permissionUnifiedScenarios.mjs'
import { createPermissionRelationshipScenarios } from './permissionRelationshipScenarios.mjs'
import { createPermissionAccessLayoutScenarios } from './permissionAccessLayoutScenarios.mjs'
import { createRoleResponsibilityScenarios } from './roleResponsibilityScenarios.mjs'
import { createPermissionRoleSwitchScenarios } from './permissionRoleSwitchScenarios.mjs'

export function createPermissionCenterScenarios({
  outputDir,
  expectText,
  assertERPThemeMode,
  assertDarkLoadingState,
  expectHeading,
  assertTextAbsent,
  assertDarkAntdStateSurfaces,
  assertPermissionSectionVisualSeparation,
  expectButton,
  assertNoHorizontalOverflow,
  assertAntdModalCentered,
  assert,
  assertNoDuplicatedAdminPageTitle,
  assertPermissionChecklistItemLayout,
  assertPaginationSizeChangerFocusStyle,
  assertShellRefreshButton,
  assertAdminRoleModalLayout,
  assertVisibleModalInputFocusStyle,
  openControlledAntSelectDropdown,
  selectVirtualizedAntOption,
}) {
  const recordAction = (page, name) => page
    .getByRole('group', { name: '当前记录操作', exact: true })
    .getByRole('button', { name, exact: true })
  const employeeAction = async (page, name) => {
    await page.getByRole('group', { name: '当前记录操作', exact: true }).waitFor()
    await waitForFiniteAnimations(page)
    const direct = recordAction(page, name)
    if (await direct.isVisible()) return direct
    await page.locator('#permission-admins-panel').getByRole('button', { name: /^更多操作/u }).click()
    const menu = page.getByRole('toolbar', { name: '更多操作', exact: true })
    const action = menu.getByRole('button', { name, exact: true })
    await action.waitFor({ state: 'visible' })
    return action
  }
  const editApproval = async (page, row) => {
    await row.click()
    await recordAction(page, '调整审批责任').click()
  }
  const accountStatus = (page, label, count) => page
    .getByRole('group', { name: '账号状态', exact: true })
    .getByRole('button', { name: `${label}，共 ${count} 个`, exact: true })

  const waitForApprovalResponsibilityInputs = async (page) => {
    await expectText(page.locator('.erp-role-center-sidebar'), 'PMC')
    const adminTab = page.getByRole('tab', { name: /员工账号/u })
    await adminTab.waitFor({ state: 'visible', timeout: 10_000 })
  }
  const selectApprovalRoleOption = async (
    page,
    selectRoot,
    { label, roleLabel }
  ) => {
    const dropdown = await openControlledAntSelectDropdown(
      page,
      selectRoot,
      label
    )
    await selectVirtualizedAntOption(page, dropdown, {
      label,
      optionLabel: roleLabel,
    })
  }
  const assertApprovalHeaderHelp = async (
    page,
    { triggerName, expectedText }
  ) => {
    const trigger = page.getByRole('button', {
      name: triggerName,
      exact: true,
    })
    await trigger.waitFor({ state: 'visible', timeout: 10_000 })
    await trigger.hover()
    let popover = page.locator('.erp-supplemental-help-popover:visible').last()
    await popover.waitFor({ state: 'visible', timeout: 10_000 })
    assert.match(String(await popover.textContent()).trim(), expectedText)

    await page.mouse.move(0, 0)
    await popover.waitFor({ state: 'hidden', timeout: 10_000 })
    await trigger.focus()
    assert.equal(
      await trigger.evaluate((node) => node === document.activeElement),
      true,
      `${triggerName}应支持键盘聚焦`
    )
    popover = page.locator('.erp-supplemental-help-popover:visible').last()
    await popover.waitFor({ state: 'visible', timeout: 10_000 })
    assert.match(String(await popover.textContent()).trim(), expectedText)
    await trigger.evaluate((node) => node.blur())
    await popover.waitFor({ state: 'hidden', timeout: 10_000 })
  }
  const verifyCurrentRoleNavigation = async (page, { mobile = false } = {}) => {
    let accessReads = 0
    const writes = []
    page.on('request', (request) => {
      if (!request.url().endsWith('/rpc/admin')) return
      const body = request.postDataJSON()
      if (body?.method === 'effective_role_access') accessReads += 1
      if (body?.method === 'set_role_settings') writes.push(body.params)
    })
    await expectHeading(page, '权限管理')
    let roleAccessRead = page.waitForResponse(
      (response) =>
        response.url().includes('/rpc/admin') &&
        response.request().postDataJSON()?.method === 'effective_role_access' &&
        response.request().postDataJSON()?.params?.role_key === 'sales'
    )
    await page
      .locator('.erp-role-template-card')
      .filter({ hasText: '业务' })
      .click()
    await roleAccessRead
    const save = page.getByRole('button', { name: '保存岗位设置', exact: true })
    const preview = page.getByRole('region', { name: '岗位实际菜单' })
    await preview.waitFor()
    assert.equal(await save.isDisabled(), true)
    assert.deepEqual(
      await preview
        .locator('.erp-role-navigation-preview__group > .ant-typography')
        .allTextContents(),
      ['工作中心', '业务模块']
    )
    assert.equal(
      await page.getByRole('tab', { name: '菜单排列', exact: true }).count(),
      0
    )
    assert.equal(await page.locator('.erp-role-navigation-editor').count(), 0)
    await assertTextAbsent(preview, '常用工作')
    await assertTextAbsent(preview, '系统推荐')
    const readCount = accessReads
    const tabs = page
      .locator('[data-page-area="operations"]')
      .getByRole('tablist', { name: '岗位导航视图' })
    const menu = tabs.getByRole('tab', { name: '实际菜单' })
    const access = tabs.getByRole('tab', { name: '页面访问' })
    await menu.waitFor()
    const tabsBefore = await tabs.boundingBox()
    if (!mobile) {
      const saveBox = await save.boundingBox()
      const sidebar = await page.locator('.erp-role-center-sidebar').boundingBox()
      const panel = await page.getByRole('tabpanel', { name: '实际菜单' }).boundingBox()
      assert(
        Math.abs(tabsBefore.y - saveBox.y) <= 1 &&
          tabsBefore.x + tabsBefore.width <= saveBox.x &&
          Math.abs(panel.y - sidebar.y) <= 1,
        '岗位导航页签与保存同排，菜单正文和岗位目录顶部对齐'
      )
    }
    await access.click()
    await page.locator('.erp-role-effective-access__results').waitFor()
    const blocked = page
      .getByRole('group', { name: '筛选页面访问' })
      .getByRole('button', { name: /不可进入/u })
    await blocked.click()
    await menu.click()
    await preview.waitFor()
    await menu.press('ArrowRight')
    assert.equal(await blocked.getAttribute('aria-pressed'), 'true', '往返保留访问筛选')
    await access.press('ArrowLeft')
    await preview.waitFor()
    const tabsAfter = await tabs.boundingBox()
    assert(
      Math.abs(tabsAfter.y - tabsBefore.y) < 1 &&
        Math.abs(tabsAfter.height - tabsBefore.height) < 1,
      '只读视图切换应保持页签条位置稳定'
    )
    assert.equal(
      accessReads,
      readCount,
      '切换菜单与页面访问不应重新读取权限解释'
    )
    assert.equal(await save.isDisabled(), true)
    const geometry = await preview.evaluate((root) => ({
      columns: getComputedStyle(
        root.querySelector('.erp-role-navigation-preview__grid')
      ).gridTemplateColumns.split(' ').length,
      overflow: root.scrollWidth > root.clientWidth + 1,
    }))
    assert.equal(geometry.columns, mobile ? 1 : 4)
    assert.equal(geometry.overflow, false)
    await assertNoHorizontalOverflow(page, '岗位实际菜单')
    assert.equal(writes.length, 0, '只查看导航不得写入岗位设置')
    if (mobile) return

    await page.getByRole('tab', { name: '岗位设置', exact: true }).click()
    await page
      .getByRole('checkbox', { name: '查看进度看板', exact: true })
      .uncheck()
    await page.getByRole('tab', { name: '岗位导航', exact: true }).click()
    await preview.getByText('未保存的功能草稿', { exact: true }).waitFor()
    assert.equal(await save.isEnabled(), true)
    await save.click()
    await confirmRoleSettings(page)
    await page
      .locator('.erp-role-center-save-status')
      .getByText('当前设置已保存', { exact: true })
      .waitFor()
    assert.equal(writes.length, 1)
    assert.equal(writes[0].expected_version, 1)
    assert.equal(writes[0].navigation_mode, 'recommended')
    assert.deepEqual(writes[0].primary_menu_paths, [])
    assert.deepEqual(writes[0].secondary_menu_paths, [])
    assert.equal(writes[0].data_scopes.length, 1)
    assert.equal(writes[0].data_scopes[0].resource_type, 'warehouse')
    assert.equal(
      writes[0].permission_keys.includes(PermissionCode.SALES_ORDER_READ),
      true
    )
    assert.equal(await save.isDisabled(), true)
    await page.reload()
    roleAccessRead = page.waitForResponse(
      (response) =>
        response.url().includes('/rpc/admin') &&
        response.request().postDataJSON()?.method === 'effective_role_access' &&
        response.request().postDataJSON()?.params?.role_key === 'sales'
    )
    await page
      .locator('.erp-role-template-card')
      .filter({ hasText: '业务' })
      .click()
    await roleAccessRead
    await page.getByRole('tab', { name: '岗位导航', exact: true }).click()
    await preview.waitFor()
    assert.equal(
      await preview.getByText('业务进度', { exact: true }).count(),
      0
    )
    assert.equal(await save.isDisabled(), true)
  }
  return [
    ...createRoleResponsibilityScenarios(),
    ...createPermissionRoleSwitchScenarios(),
    ...createPermissionAccessLayoutScenarios({
      openControlledAntSelectDropdown,
      selectVirtualizedAntOption,
    }),
    ...createPermissionRelationshipScenarios({
      assert,
      assertNoHorizontalOverflow,
    }),
    ...createPermissionUnifiedScenarios({ assert, assertNoHorizontalOverflow }),
    {
      name: 'permission-center-loading-state',
      path: '/erp/system/permissions?__style_l1_admin_list_delay=900',
      auth: 'admin',
      themeMode: 'dark',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectText(page, '岗位设置加载中')
        await expectText(page, '正在加载员工账号和岗位，请稍候...')
        await assertERPThemeMode(page, {
          scenarioName: 'permission-center-loading-state',
          expectedMode: 'dark',
          expectedEffectiveTheme: 'dark',
        })
        await assertDarkLoadingState(page, {
          scenarioName: 'permission-center-loading-state',
        })
        await expectHeading(page, '权限管理')
        await assertTextAbsent(page, '岗位设置加载中')
        await assertDarkAntdStateSurfaces(page, {
          scenarioName: 'permission-center-loading-state',
        })
        await assertPermissionSectionVisualSeparation(page, {
          scenarioName: 'permission-center-loading-state',
        })
      },
    },
    {
      name: 'permission-center-approval-unconfigured',
      path: '/erp/system/permissions',
      auth: 'admin',
      approvalSettingsMode: 'unconfigured',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '权限管理')
        await waitForApprovalResponsibilityInputs(page)
        await page.getByRole('tab', { name: /审批责任/ }).click()
        await expectText(page, '待初始化')
        const salesRow = page.getByRole('row', { name: /销售订单审批/ })
        const purchaseRow = page.getByRole('row', { name: /采购订单审批/ })
        const shipmentRow = page.getByRole('row', { name: /出货财务放行/ })
        await expectText(salesRow, '待设置')
        await expectText(salesRow, '主办 · 业务')
        await expectText(salesRow, '升级 · 老板')
        await expectText(purchaseRow, '待设置')
        await expectText(purchaseRow, '主办 · 采购')
        await expectText(purchaseRow, '升级 · 老板')
        await expectText(shipmentRow, '待设置')
        await expectText(shipmentRow, '主办 · 财务')
        await expectText(shipmentRow, '升级 · 老板')
        await expectText(page, '推荐责任等待保存')
        await expectText(page, '保存前自动检查')
        await assertTextAbsent(page, '尚未发布审批责任')
        await expectButton(page, '保存并生效')
        await assertNoHorizontalOverflow(
          page,
          'permission-center-approval-unconfigured'
        )
      },
    },
    {
      name: 'permission-center-approval-responsibility',
      path: '/erp/system/permissions?tab=approvals',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '权限管理')
        await page.getByRole('tab', { name: '员工账号', exact: true }).waitFor()
        assert.equal(
          await page
            .getByRole('tab', { name: /审批责任/ })
            .getAttribute('aria-selected'),
          'true',
          '审批责任深链应直接进入对应页签'
        )
        await expectText(page, '设置审批条件，以及主办、备用和升级责任')
        await expectText(page, '销售订单审批')
        await expectText(page, '采购订单审批')
        await expectText(page, '出货财务放行')
        await assertTextAbsent(page, '付款审批')
        await expectText(page, '业务')
        await expectText(page, '老板')
        await assertApprovalHeaderHelp(page, {
          triggerName: '审批条件说明',
          expectedText: /同币种金额低于门槛免审/u,
        })
        await assertApprovalHeaderHelp(page, {
          triggerName: '责任顺序说明',
          expectedText: /不是多人逐级会签/u,
        })
        const disabledShipmentRow = page.getByRole('row', {
          name: /出货财务放行/,
        })
        await expectText(disabledShipmentRow, '停用')
        await expectText(disabledShipmentRow, '不参与流程')
        await editApproval(page, page.getByRole('row', { name: /销售订单审批/ }))
        const dialog = page
          .getByRole('dialog')
          .filter({ hasText: '调整销售订单审批' })
        await expectText(dialog, '主要由谁审批')
        await expectText(dialog, '主办无人可处理时')
        await expectText(dialog, '超时或需要升级时')
        const primaryTier = dialog
          .locator('.erp-approval-responsibility-form__tier')
          .first()
        await primaryTier.locator('.ant-select').nth(1).click()
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText('指定一名员工', { exact: true })
          .click()
        await primaryTier.locator('.ant-select').nth(2).click()
        const employeeOptions = page.locator('.ant-select-dropdown:visible')
        await employeeOptions
          .getByText('综合跟单（multi-role-employee）', { exact: true })
          .waitFor({ state: 'visible' })
        await employeeOptions
          .getByText('业务助理（assistant-admin）', { exact: true })
          .waitFor({ state: 'visible' })
        await employeeOptions
          .getByText('suspended-finance', { exact: true })
          .waitFor({ state: 'detached' })
        await employeeOptions
          .getByText('综合跟单（multi-role-employee）', { exact: true })
          .click()
        const primaryRole = primaryTier.locator('.ant-select').first()
        await primaryRole.locator('.ant-select-clear').click()
        await primaryRole.getByText('选择岗位', { exact: true }).waitFor()
        const employee = primaryTier.locator('.ant-select').nth(2)
        assert.equal(
          await employee.getByRole('combobox').isDisabled(),
          true,
          '清空岗位后不能继续选择员工'
        )
        await employee.getByText('请先选择审批岗位', { exact: true }).waitFor()
        assert.equal(
          await employee.locator('.ant-select-selection-item').count(),
          0,
          '清空岗位同步清除指定员工'
        )
        assert.equal(
          await primaryTier
            .locator('.ant-select')
            .nth(1)
            .locator('.ant-select-clear')
            .count(),
          0,
          '承接方式必须保留有效模式'
        )
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await dialog
          .locator('.ant-form-item-explain-error')
          .filter({ hasText: '请选择主要审批岗位' })
          .waitFor()
        await selectApprovalRoleOption(page, primaryRole, {
          label: '主要审批岗位',
          roleLabel: '业务',
        })
        await employee.click()
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText('综合跟单（multi-role-employee）', { exact: true })
          .click()
        const backupTier = dialog
          .locator('.erp-approval-responsibility-form__tier')
          .nth(1)
        const backupRoleSelect = backupTier.locator('.ant-select').first()
        await selectApprovalRoleOption(page, backupRoleSelect, {
          label: '审批备用岗位',
          roleLabel: 'PMC',
        })
        await assertAntdModalCentered(
          page,
          dialog,
          'permission-center-approval-responsibility'
        )
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await expectText(
          page.getByRole('row', { name: /销售订单审批/ }),
          '备用 · PMC'
        )
        await expectButton(page, '保存并生效')
        await page
          .getByRole('button', { name: '保存并生效', exact: true })
          .click()
        await expectText(page, '已生效')
        await assertTextAbsent(page, '确认并生效')
      },
    },
    {
      name: 'permission-center-approval-amount-condition',
      path: '/erp/system/permissions',
      auth: 'admin',
      viewport: { width: 1280, height: 900 },
      verify: async (page) => {
        const applied = []
        page.on('request', (request) => {
          if (
            !request.url().includes('/rpc/customer_config') ||
            request.method() !== 'POST'
          ) {
            return
          }
          const body = request.postDataJSON()
          if (body?.method === 'apply_approval_settings') {
            applied.push(body.params)
          }
        })
        await expectHeading(page, '权限管理')
        await waitForApprovalResponsibilityInputs(page)
        await page.getByRole('tab', { name: /审批责任/ }).click()
        const row = page.getByRole('row', { name: /销售订单审批/ })
        await expectText(row, '全部审批')
        const edit = async () => {
          await editApproval(page, row)
          return page
            .getByRole('dialog')
            .filter({ hasText: '调整销售订单审批' })
        }
        const apply = async () => {
          await page
            .getByRole('button', { name: '保存并生效', exact: true })
            .click()
          await expectText(
            page.locator('.erp-approval-responsibility__header'),
            '已生效'
          )
        }
        let dialog = await edit()
        await dialog
          .getByRole('radio', { name: '按金额审批', exact: true })
          .check()
        await dialog
          .getByLabel('审批起始金额', { exact: true })
          .fill('10000.01')
        await expectText(dialog, '金额不完整或币种不匹配时仍需审批')
        await assertAntdModalCentered(
          page,
          dialog,
          'permission-center-approval-amount-condition'
        )
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await expectText(row, 'CNY 10,000.01 起需审批')
        await apply()
        assert.deepEqual(
          applied
            .at(-1)
            .items.find((item) => item.approval_key === 'sales_order')
            .condition,
          { mode: 'amount', amount: '10000.01', currency: 'CNY' }
        )
        dialog = await edit()
        assert.equal(
          await dialog.getByLabel('审批起始金额', { exact: true }).inputValue(),
          '10000.01'
        )
        await dialog.getByLabel('审批起始金额', { exact: true }).fill('0')
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await expectText(row, '全部审批')
        await apply()
        assert.deepEqual(
          applied
            .at(-1)
            .items.find((item) => item.approval_key === 'sales_order')
            .condition,
          { mode: 'all', amount: '', currency: '' }
        )
        dialog = await edit()
        assert.equal(
          await dialog
            .getByRole('radio', { name: '全部审批', exact: true })
            .isChecked(),
          true
        )
        assert.equal(
          await dialog.getByLabel('审批起始金额', { exact: true }).count(),
          0
        )
        await dialog
          .getByRole('radio', { name: '按金额审批', exact: true })
          .check()
        await dialog.getByLabel('审批起始金额', { exact: true }).fill('50000')
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        const confirm = page
          .getByRole('dialog')
          .filter({ hasText: '放弃本次审批设置调整' })
        await confirm
          .getByRole('button', { name: '放弃调整', exact: true })
          .click()
        await expectText(row, '全部审批')
        await editApproval(page, page.getByRole('row', { name: /出货财务放行/ }))
        const shipment = page
          .getByRole('dialog')
          .filter({ hasText: '调整出货财务放行' })
        await expectText(shipment, '出货财务确认保持全部审批')
        assert.equal(
          await shipment.getByRole('radio', { name: '按金额审批' }).count(),
          0
        )
        await shipment
          .getByRole('button', { name: '取消', exact: true })
          .click()
        dialog = await edit()
        await dialog
          .getByRole('radio', { name: '按金额审批', exact: true })
          .check()
        await dialog
          .getByLabel('审批起始金额', { exact: true })
          .fill('10000.01')
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await apply()
        await expectText(row, 'CNY 10,000.01 起需审批')
        await assertNoHorizontalOverflow(
          page,
          'permission-center-approval-amount-condition'
        )
        const geometry = await row
          .locator('td')
          .first()
          .evaluate((cell) => {
            const table = cell.closest('.ant-table-wrapper')
            if (!table) {
              throw new Error('审批责任表格容器不存在')
            }
            const scrollSurface =
              table.querySelector('.ant-table-content, .ant-table-body') ||
              table
            return {
              cellLeft: cell.getBoundingClientRect().left,
              tableLeft: table.getBoundingClientRect().left,
              width: scrollSurface.clientWidth,
              scrollWidth: scrollSurface.scrollWidth,
              scrollLeft: scrollSurface.scrollLeft,
              position: getComputedStyle(cell).position,
            }
          })
        assert(
          geometry.cellLeft >= geometry.tableLeft - 1,
          `审批事项列被截断：${JSON.stringify(geometry)}`
        )
      },
    },
    {
      name: 'permission-center-approval-confirmation-recovery',
      path: '/erp/system/permissions',
      auth: 'admin',
      approvalSettingsMode: 'confirmation_recovery',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const approvalReadRequests = new Set()
        let lastApprovalReadActivity = Date.now()
        const approvalReadMethod = (request) => {
          if (!request.url().includes('/rpc/customer_config')) return ''
          return request.postDataJSON()?.method || ''
        }
        const trackApprovalRead = (request) => {
          if (approvalReadMethod(request) !== 'get_approval_settings') return
          approvalReadRequests.add(request)
          lastApprovalReadActivity = Date.now()
        }
        const finishApprovalRead = (request) => {
          if (!approvalReadRequests.delete(request)) return
          lastApprovalReadActivity = Date.now()
        }
        page.on('request', trackApprovalRead)
        page.on('requestfinished', finishApprovalRead)
        page.on('requestfailed', finishApprovalRead)
        const waitForApprovalReadsIdle = async () => {
          const deadline = Date.now() + 5_000
          while (
            approvalReadRequests.size > 0 ||
            Date.now() - lastApprovalReadActivity < 250
          ) {
            assert(
              Date.now() < deadline,
              `审批责任读取未在 5 秒内稳定: in_flight=${approvalReadRequests.size}`
            )
            await page.waitForTimeout(25)
          }
        }
        const waitForApprovalResponse = (method, predicate = () => true) =>
          page.waitForResponse(async (response) => {
            if (
              !response.url().includes('/rpc/customer_config') ||
              response.status() !== 200
            ) {
              return false
            }
            const requestBody = response.request().postDataJSON() || {}
            if (requestBody.method !== method) return false
            const responseBody = await response.json()
            return predicate(responseBody)
          })
        await expectHeading(page, '权限管理')
        await waitForApprovalResponsibilityInputs(page)
        const initialSettingsRead = waitForApprovalResponse(
          'get_approval_settings',
          (body) => Array.isArray(body?.result?.data?.approval_settings?.items)
        )
        await page.getByRole('tab', { name: /审批责任/ }).click()
        await initialSettingsRead
        await waitForApprovalReadsIdle()
        await editApproval(page, page.getByRole('row', { name: /销售订单审批/ }))
        const dialog = page
          .getByRole('dialog')
          .filter({ hasText: '调整销售订单审批' })
        await dialog.waitFor({ state: 'visible', timeout: 10_000 })
        await dialog.evaluate(async (node) => {
          await Promise.all(
            node
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished.catch(() => undefined))
          )
        })
        const backupTier = dialog
          .locator('.erp-approval-responsibility-form__tier')
          .nth(1)
        const backupRoleSelect = backupTier.locator('.ant-select').first()
        await selectApprovalRoleOption(page, backupRoleSelect, {
          label: '审批恢复备用岗位',
          roleLabel: 'PMC',
        })
        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await page
          .getByRole('button', { name: '保存并生效', exact: true })
          .click({ trial: true })
        const applyResponse = waitForApprovalResponse(
          'apply_approval_settings',
          (body) => body?.result?.data?.revision?.status === 'active'
        )
        const failedReadbackResponse = waitForApprovalResponse(
          'get_approval_settings',
          (body) => !Array.isArray(body?.result?.data?.approval_settings?.items)
        )
        await page
          .getByRole('button', { name: '保存并生效', exact: true })
          .click()
        await Promise.all([applyResponse, failedReadbackResponse])
        await expectText(page, '正在等待确认生效结果')
        const confirmButton = page
          .locator('.erp-approval-responsibility__actions button:visible')
          .filter({ hasText: /^确认并生效$/u })
        await confirmButton.waitFor({ state: 'visible', timeout: 10_000 })
        await page.waitForFunction(() => {
          const button = Array.from(
            document.querySelectorAll(
              '.erp-approval-responsibility__actions button'
            )
          ).find(
            (candidate) =>
              String(candidate.textContent || '').trim() === '确认并生效'
          )
          return (
            button instanceof HTMLButtonElement &&
            !button.disabled &&
            !button.classList.contains('ant-btn-loading')
          )
        })
        const confirmedReadbackResponse = waitForApprovalResponse(
          'get_approval_settings',
          (body) => Array.isArray(body?.result?.data?.approval_settings?.items)
        )
        await confirmButton.click()
        await confirmedReadbackResponse
        await expectText(page, '审批设置已保存并生效')
        await expectText(page, '已生效')
      },
    },
    {
      name: 'permission-center-approval-role-permission-drift',
      path: '/erp/system/permissions',
      auth: 'admin',
      approvalSettingsMode: 'role_permission_drift',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '权限管理')
        await waitForApprovalResponsibilityInputs(page)
        await page.getByRole('tab', { name: /审批责任/ }).click()
        await editApproval(page, page.getByRole('row', { name: /销售订单审批/ }))
        const dialog = page
          .getByRole('dialog')
          .filter({ hasText: '调整销售订单审批' })
        await expectText(dialog, '当前设置包含不可用岗位')
        await expectText(dialog, '业务：未开启审批功能')
        await expectText(dialog, '当前只有“老板”具备审批资格')
        await assertTextAbsent(dialog, 'sales')

        const primaryRoleSelect = dialog
          .locator('.erp-approval-responsibility-form__tier')
          .first()
          .locator('.ant-select')
          .first()
        await expectText(primaryRoleSelect, '业务（未开启审批功能）')
        await primaryRoleSelect.click()
        const dropdown = page.locator('.ant-select-dropdown:visible')
        await dropdown.waitFor({ state: 'visible' })
        await dropdown
          .locator('.ant-select-item-option-disabled')
          .filter({ hasText: /^业务（未开启审批功能）$/u })
          .waitFor({ state: 'visible' })
        await dropdown
          .locator('.ant-select-item-option-disabled')
          .filter({ hasText: /^老板（已用于升级责任）$/u })
          .waitFor({ state: 'visible' })
        const disabledRoleLabels = await dropdown
          .locator(
            '.ant-select-item-option-disabled .ant-select-item-option-content'
          )
          .allTextContents()
        const normalizedDisabledRoleLabels = disabledRoleLabels.map((label) =>
          label.trim()
        )
        assert.equal(
          normalizedDisabledRoleLabels.filter(
            (label) => label === '业务（未开启审批功能）'
          ).length,
          1,
          `业务岗位应唯一标记为缺少审批资格: ${JSON.stringify(disabledRoleLabels)}`
        )
        assert.equal(
          normalizedDisabledRoleLabels.filter(
            (label) => label === '老板（已用于升级责任）'
          ).length,
          1,
          `老板岗位应唯一标记为升级责任冲突: ${JSON.stringify(disabledRoleLabels)}`
        )
        const visibleRoleLabels = await dropdown
          .locator('.ant-select-item-option-content')
          .allTextContents()
        assert.equal(
          visibleRoleLabels.some((label) => label.trim() === 'sales'),
          false,
          `岗位候选不应显示原始 role key: ${JSON.stringify(visibleRoleLabels)}`
        )
        await page.keyboard.press('Escape')

        await dialog
          .getByRole('button', { name: '保存调整', exact: true })
          .click()
        await expectText(dialog, '当前岗位未开启审批功能，请先在岗位设置中开启')
        await assertAntdModalCentered(
          page,
          dialog,
          'permission-center-approval-role-permission-drift'
        )
        await assertNoHorizontalOverflow(
          page,
          'permission-center-approval-role-permission-drift'
        )
      },
    },
    {
      name: 'permission-center-desktop',
      path: '/erp/system/permissions?__style_l1_permission_draft_delay=900',
      auth: 'admin',
      viewport: { width: 1486, height: 1058 },
      verify: async (page) => {
        await expectHeading(page, '权限管理')
        await expectText(page, '岗位设置')
        await expectText(page, '员工账号')
        await page
          .getByRole('table', { name: '岗位功能权限', exact: true })
          .waitFor()
        await expectText(page, '数据范围')
        await expectText(page, '敏感字段')
        await expectText(page, '岗位导航')
        await assertTextAbsent(page, '先设置岗位，再分配账号')
        await assertTextAbsent(page, '已分配账号')
        await assertTextAbsent(page, '重点功能')
        await assertTextAbsent(page, '先看菜单结果，再选择页内操作')
        await assertTextAbsent(page, '菜单入口和页内操作分开控制')
        const financeEffectiveAccessRead = page.waitForResponse((response) => {
          if (
            !response.url().includes('/rpc/admin') ||
            response.status() !== 200
          ) {
            return false
          }
          const body = response.request().postDataJSON()
          return (
            body?.method === 'effective_role_access' &&
            body?.params?.role_key === 'finance' &&
            !Array.isArray(body?.params?.permission_keys)
          )
        })
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '财务' })
          .click()
        await financeEffectiveAccessRead
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            )
        )
        await expectText(
          page.locator('.erp-permission-capability-summary'),
          '项功能'
        )
        await expectText(page.locator('.erp-role-center-tools'), '关联账号')
        assert.equal(
          await page.locator('.erp-role-center-metrics').count(),
          0,
          '权限中心不应保留重复的四块统计卡'
        )
        const permissionHelpTrigger = page.getByRole('button', {
          name: '菜单与操作说明',
        })
        // 全量串行运行会继承上一场景的鼠标位置；先清除 hover，再用 focus
        // 确定性打开浮层。AntD 可能替换 portal 节点，后续始终解析当前可见节点。
        await page.mouse.move(20, 20)
        await permissionHelpTrigger.blur()
        await page.waitForFunction(() =>
          [...document.querySelectorAll('.erp-permission-help-popover')].every(
            (node) => !node.checkVisibility()
          )
        )
        await permissionHelpTrigger.focus()
        await permissionHelpTrigger.press('Enter')
        await page.waitForFunction(() => {
          const popovers = [
            ...document.querySelectorAll('.erp-permission-help-popover'),
          ]
          return popovers.some((node) => {
            const rect = node.getBoundingClientRect()
            return (
              node.checkVisibility() && rect.width >= 240 && rect.height >= 90
            )
          })
        })
        const permissionHelpPopover = page
          .locator('.erp-permission-help-popover:visible')
          .filter({ hasText: '当前调整仅预览，保存岗位设置后生效' })
          .last()
        await permissionHelpPopover.waitFor({ state: 'visible' })
        await expectText(permissionHelpPopover, '菜单与操作')
        await expectText(permissionHelpPopover, '查看类功能决定菜单是否出现')
        await expectText(
          permissionHelpPopover,
          '当前调整仅预览，保存岗位设置后生效'
        )
        // Element screenshots wait for the opening animation to settle before measuring.
        await permissionHelpPopover.screenshot({
          path: 'output/playwright/style-l1/permission-center-help-popover-card.png',
        })
        const permissionHelpBox = await permissionHelpPopover.boundingBox()
        assert(
          permissionHelpBox &&
            permissionHelpBox.width >= 240 &&
            permissionHelpBox.height >= 90,
          `菜单与操作浮层尺寸异常: ${JSON.stringify(permissionHelpBox)}`
        )
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-help-popover.png',
          fullPage: false,
        })
        await permissionHelpTrigger.press('Escape')
        await permissionHelpTrigger.blur()
        await page.mouse.move(20, 20)
        await permissionHelpPopover.waitFor({
          state: 'hidden',
          timeout: 5000,
        })
        await page.getByRole('button', { name: '关联账号（3）' }).click()
        const associatedAccounts = page.locator('.erp-role-associated-accounts')
        await expectText(associatedAccounts, '当前岗位账号')
        await expectText(associatedAccounts, '只读核对')
        await expectText(associatedAccounts, 'style-l1-admin')
        await expectText(associatedAccounts, '始终启用')
        await expectText(associatedAccounts, '超级管理员')
        await expectText(associatedAccounts, 'multi-role-employee')
        await expectText(associatedAccounts, '启用')
        await expectText(associatedAccounts, '业务')
        await expectText(associatedAccounts, 'suspended-finance')
        await expectText(associatedAccounts, '临时停用')
        await associatedAccounts.screenshot({
          path: 'output/playwright/style-l1/permission-center-associated-accounts.png',
        })
        await associatedAccounts
          .getByRole('button', { name: '去员工账号管理' })
          .click()
        await associatedAccounts.waitFor({ state: 'hidden' })
        await expectText(page, '命中 3/7 个员工账号')
        const filteredAdminSearch = page.getByPlaceholder('搜员工')
        assert.equal(
          await filteredAdminSearch.inputValue(),
          '财务',
          '从岗位详情进入员工账号时应按当前岗位筛选'
        )
        await page.getByRole('tab', { name: /岗位设置/u }).click()
        await page.getByRole('tab', { name: /岗位设置/u }).click()
        assert.equal(
          await page.getByRole('textbox', { name: '搜索功能或页面' }).count(),
          1,
          '权限中心应提供按业务名称查找功能的入口'
        )
        const selectedOnlySwitch = page.getByRole('switch', {
          name: '只看已选',
        })
        await selectedOnlySwitch.click()
        assert.equal(
          await page.locator('.erp-permission-checklist__section').count(),
          4,
          '只看已选保留已选功能所在业务域'
        )
        await selectedOnlySwitch.click()
        const financeDomain = page
          .getByRole('navigation', { name: '业务域' })
          .getByRole('button', { name: /^财务，/ })
        await financeDomain.focus()
        await page.keyboard.press('Enter')
        await page.locator('[data-permission-module="finance"][data-current="true"]').waitFor()
        assert.equal(await financeDomain.getAttribute('aria-current'), 'true')
        const permissionModuleTitles = await page
          .locator('.erp-permission-checklist__title strong')
          .allTextContents()
        for (const expectedTitle of ['敏感字段', '财务']) {
          assert(
            permissionModuleTitles.includes(expectedTitle),
            `权限中心缺少业务分类“${expectedTitle}”: ${JSON.stringify(permissionModuleTitles)}`
          )
        }
        assert(
          !permissionModuleTitles.includes('其他功能') &&
            !permissionModuleTitles.includes('未分类功能') &&
            new Set(permissionModuleTitles).size ===
              permissionModuleTitles.length,
          `权限中心不应出现重复或未分类模块: ${JSON.stringify(permissionModuleTitles)}`
        )
        assert.equal(
          await page
            .locator(
              '[data-permission-module="system"], [data-permission-module="customer_config"], [data-permission-module="process_runtime"]'
            )
            .count(),
          0,
          '控制面权限不得出现在业务岗位可用功能中'
        )
        const financePermissionSection = page.locator(
          '.erp-permission-checklist__section[data-permission-module="finance"]'
        )
        await expectText(financePermissionSection, '确认应收')
        const confirmReceivable = page.getByRole('checkbox', {
          name: '确认应收',
          exact: true,
        })
        assert.equal(await confirmReceivable.isChecked(), true)
        assert.equal(await confirmReceivable.isEnabled(), true)
        assert.ok(
          (await page
            .locator('.erp-permission-row input:not(:disabled)')
            .count()) > 0
        )
        await page
          .getByRole('checkbox', { name: '查看进度看板', exact: true })
          .uncheck()
        await page.getByText('有未保存调整', { exact: true }).waitFor()
        await selectedOnlySwitch.click()
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'auto' }))
        await page.waitForTimeout(400)
        const latestMessage = page.locator('.ant-message-notice').last()
        if (await latestMessage.count()) {
          await latestMessage.waitFor({ state: 'detached', timeout: 5000 })
        }
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-final-desktop.png',
          fullPage: false,
        })
        await selectedOnlySwitch.click()
        const salesAccessRead = page.waitForResponse(
          (response) =>
            response.url().includes('/rpc/admin') &&
            response.request().postDataJSON()?.method ===
              'effective_role_access' &&
            response.request().postDataJSON()?.params?.role_key === 'sales'
        )
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '业务' })
          .click()
        await expectText(page, '放弃未保存的岗位调整？')
        await page.getByRole('button', { name: '放弃修改' }).click()
        await salesAccessRead
        await page.getByRole('tab', { name: /岗位设置/u }).click()
        assert.equal(
          await page.getByRole('combobox', { name: '仓库范围模式' }).count(),
          0
        )
        await expectText(page, '数据范围')
        await page
          .getByRole('button', { name: '查看敏感字段', exact: true })
          .click()
        await expectText(page, '电话、地址、单价、金额和结算资料由独立权限控制')
        await expectText(page, '销售商业')
        await page.waitForTimeout(350)
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-policy-tabs.png',
          fullPage: true,
        })
        await page
          .getByRole('dialog')
          .getByRole('button', { name: '关闭', exact: true })
          .click()
        await page.getByRole('tab', { name: /岗位导航/u }).click()
        const navigationWorkspaceTabs = page.getByRole('tablist', {
          name: '岗位导航视图',
        })
        const navigationLayoutTab = navigationWorkspaceTabs.getByRole('tab', {
          name: '实际菜单',
        })
        const pageAccessTab = navigationWorkspaceTabs.getByRole('tab', {
          name: /^页面访问$/u,
        })
        assert.equal(
          await navigationLayoutTab.getAttribute('aria-selected'),
          'true',
          '页面与导航应默认进入岗位导航'
        )
        await pageAccessTab.waitFor({ state: 'visible' })
        await expectText(page, '侧栏入口')
        await expectText(page, '工作中心')
        await assertTextAbsent(page, '常用工作')
        await assertTextAbsent(
          page.getByRole('region', { name: '岗位实际菜单' }),
          '工具与查询'
        )
        await assertTextAbsent(page.getByRole('region', { name: '岗位实际菜单' }), '系统管理')
        await assertTextAbsent(page, '更多功能')
        await expectText(page, '工作台')
        await expectText(page, '任务管理')
        await expectText(page, '基础资料')
        await expectText(page, '销售管理')
        await expectText(page, '仓储管理')
        await assertTextAbsent(
          page.getByRole('region', { name: '岗位实际菜单' }),
          '历史记录中心'
        )
        await assertTextAbsent(page.getByRole('region', { name: '岗位实际菜单' }), '帮助中心')
        await pageAccessTab.click()
        await expectText(page, '已按公司当前启用配置核对')
        const accessHelp = page.getByRole('button', {
          name: '页面访问说明',
          exact: true,
        })
        await accessHelp.focus()
        await accessHelp.press('Enter')
        await expectText(page, '页面内的操作还会单独校验')
        await accessHelp.press('Escape')
        await accessHelp.blur()
        await expectText(page, '显示')
        const permissionMapMetrics = await page.evaluate(() => {
          const table = document.querySelector(
            '.erp-role-effective-access .ant-table'
          )
          const holder = table?.querySelector('.ant-table-container')
          return {
            width: table?.getBoundingClientRect().width || 0,
            scrollWidth: holder?.scrollWidth || 0,
            clientWidth: holder?.clientWidth || 0,
          }
        })
        assert(
          permissionMapMetrics.width > 0 &&
            permissionMapMetrics.scrollWidth <=
              permissionMapMetrics.clientWidth + 1,
          `权限地图表格出现横向溢出: ${JSON.stringify(permissionMapMetrics)}`
        )
        await navigationLayoutTab.click()
        const navigationPreviewMetrics = await page.evaluate(() => {
          const preview = document.querySelector('.erp-role-navigation-preview')
          const grid = preview?.querySelector(
            '.erp-role-navigation-preview__grid'
          )
          const groups = grid?.querySelectorAll(
            '.erp-role-navigation-preview__group'
          )
          const columns = grid
            ? window.getComputedStyle(grid).gridTemplateColumns
            : ''
          return {
            hasPreview: Boolean(preview),
            groupLabels: [...groups].map((group) =>
              group.querySelector(':scope > .ant-typography').textContent
            ),
            columns,
            scrollWidth: preview?.scrollWidth || 0,
            clientWidth: preview?.clientWidth || 0,
          }
        })
        assert.deepEqual(navigationPreviewMetrics.groupLabels, ['工作中心', '业务模块'])
        assert(
          navigationPreviewMetrics.hasPreview &&
            navigationPreviewMetrics.columns.split(' ').length === 4 &&
            navigationPreviewMetrics.scrollWidth <=
              navigationPreviewMetrics.clientWidth + 1,
          `权限中心导航预览桌面布局异常: ${JSON.stringify(navigationPreviewMetrics)}`
        )
        await page.locator('.erp-role-navigation-preview').screenshot({
          path: 'output/playwright/style-l1/permission-center-navigation-preview.png',
        })
        assert.equal(
          await page.getByRole('button', { name: '保存岗位设置' }).isDisabled(),
          true
        )
        await pageAccessTab.click()
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-permission-map.png',
          fullPage: true,
        })
        await expectText(page, '查看功能与页面操作的对应关系')
        await expectText(page, '可进入')
        await expectText(page, '不可进入')
        await page.getByRole('tab', { name: /岗位设置/u }).click()
        await assertTextAbsent(page, '当前角色权限尚未保存')
        await assertTextAbsent(page, '角色名称可按岗位调整，职责权限保持统一')
        await assertTextAbsent(page, 'system.role.permission.manage')
        await assertTextAbsent(page, '当前客户角色模板')
        await assertTextAbsent(page, '客户模板')
        await assertTextAbsent(page, '不同甲方')
        await expectText(page, '保存岗位设置')
        await assertNoDuplicatedAdminPageTitle(page, {
          scenarioName: 'permission-center-desktop',
        })
        const roleCenterMetrics = await page.evaluate(() => {
          const activeTab = document.querySelector(
            '.erp-permission-tabs [role=tab][aria-selected=true]'
          )
          const tabIndicator = document.querySelector('.erp-permission-tabs')
          const activeTabStyle =
            activeTab instanceof HTMLElement
              ? window.getComputedStyle(activeTab)
              : null
          const tabIndicatorStyle =
            tabIndicator instanceof HTMLElement
              ? window.getComputedStyle(tabIndicator, '::before')
              : null
          const adminSection = document.querySelector(
            '#permission-admins-panel .erp-business-data-table-card'
          )
          const roleSection = document.querySelector(
            '.erp-permission-section--roles'
          )
          const layout = document.querySelector('.erp-role-center-layout')
          const sidebar = document.querySelector('.erp-role-center-sidebar')
          const detail = document.querySelector('.erp-role-center-detail')
          const checklist = document.querySelector('.erp-permission-checklist')
          const capabilityOverview = document.querySelector(
            '.erp-role-capability-overview'
          )
          const adminRect = adminSection?.getBoundingClientRect()
          const roleRect = roleSection?.getBoundingClientRect()
          const layoutRect = layout?.getBoundingClientRect()
          const sidebarRect = sidebar?.getBoundingClientRect()
          const detailRect = detail?.getBoundingClientRect()
          return {
            hasAdminSection: Boolean(adminSection),
            hasRoleSection: Boolean(roleSection),
            activeTabText: String(activeTab?.textContent || '').trim(),
            activeTabTransitionDuration:
              activeTabStyle?.transitionDuration || '',
            tabIndicatorReady:
              tabIndicator?.getAttribute('data-sliding-ready') === 'true',
            tabIndicatorTransitionDuration:
              tabIndicatorStyle?.transitionDuration || '',
            adminTop: adminRect?.top || 0,
            adminHeight: adminRect?.height || 0,
            roleTop: roleRect?.top || 0,
            roleHeight: roleRect?.height || 0,
            hasLayout: Boolean(layout),
            layoutWidth: layoutRect?.width || 0,
            sidebarWidth: sidebarRect?.width || 0,
            detailWidth: detailRect?.width || 0,
            documentScrollWidth: document.documentElement.scrollWidth,
            documentClientWidth: document.documentElement.clientWidth,
            checklistScrollWidth: checklist?.scrollWidth || 0,
            checklistClientWidth: checklist?.clientWidth || 0,
            matrixColumns: document.querySelectorAll(
              '.erp-permission-matrix thead th'
            ).length,
            capabilityScrollWidth: capabilityOverview?.scrollWidth || 0,
            capabilityClientWidth: capabilityOverview?.clientWidth || 0,
          }
        })
        assert(
          roleCenterMetrics.activeTabText.includes('岗位设置') &&
            roleCenterMetrics.hasRoleSection &&
            roleCenterMetrics.roleHeight > 0,
          `权限管理默认应先显示岗位设置 tab: ${JSON.stringify(roleCenterMetrics)}`
        )
        assert(
          String(roleCenterMetrics.activeTabTransitionDuration)
            .split(',')
            .some((part) => Number.parseFloat(part) > 0) &&
            roleCenterMetrics.tabIndicatorReady &&
            String(roleCenterMetrics.tabIndicatorTransitionDuration)
              .split(',')
              .some((part) => Number.parseFloat(part) > 0),
          `权限管理 tab 缺少全局平滑过渡: ${JSON.stringify(roleCenterMetrics)}`
        )
        assert(
          roleCenterMetrics.hasLayout &&
            Math.abs(roleCenterMetrics.sidebarWidth - 160) <= 1 &&
            roleCenterMetrics.detailWidth >= 640,
          `权限管理角色中心布局宽度异常: ${JSON.stringify(roleCenterMetrics)}`
        )
        assert(
          roleCenterMetrics.documentScrollWidth <=
            roleCenterMetrics.documentClientWidth + 1,
          `权限管理页面出现横向溢出: ${JSON.stringify(roleCenterMetrics)}`
        )
        assert(
          roleCenterMetrics.matrixColumns === 5 &&
            roleCenterMetrics.checklistScrollWidth <=
              roleCenterMetrics.checklistClientWidth + 1,
          `权限管理权限矩阵出现横向溢出: ${JSON.stringify(roleCenterMetrics)}`
        )
        assert(
          roleCenterMetrics.capabilityScrollWidth <=
            roleCenterMetrics.capabilityClientWidth + 1,
          `权限管理岗位能力视图出现横向溢出: ${JSON.stringify(roleCenterMetrics)}`
        )
        await assertPermissionChecklistItemLayout(page, {
          scenarioName: 'permission-center-desktop',
        })
        await expectText(page, '只看已选')
        await page
          .getByRole('checkbox', { name: '查看进度看板', exact: true })
          .uncheck()
        await expectText(page, '有未保存调整')
        const roleCards = page.locator('.erp-role-template-card')
        if ((await roleCards.count()) > 1) {
          await page
            .locator('.erp-role-template-card[aria-pressed="false"]')
            .first()
            .click()
          await expectText(page, '放弃未保存的岗位调整？')
          await page.getByRole('button', { name: '继续编辑' }).click()
          await expectText(page, '有未保存调整')
        }
        await page.getByRole('tab', { name: /员工账号/ }).click()
        await expectText(page, '切换页面前要放弃未保存的修改吗？')
        await page.getByRole('button', { name: '放弃修改' }).click()
        await page.getByRole('textbox', { name: '搜索员工账号' }).waitFor()
        await expectText(page, '创建员工账号')
        await expectText(page, '超级管理员')
        const adminTabMetrics = await page.evaluate(() => {
          const activeTab = document.querySelector(
            '.erp-permission-tabs [role=tab][aria-selected=true]'
          )
          const adminSection = document.querySelector(
            '#permission-admins-panel .erp-business-data-table-card'
          )
          const table = document.querySelector(
            '#permission-admins-panel .erp-business-data-table-card .ant-table'
          )
          const adminRect = adminSection?.getBoundingClientRect()
          const tableRect = table?.getBoundingClientRect()
          return {
            activeTabText: String(activeTab?.textContent || '').trim(),
            hasAdminSection: Boolean(adminSection),
            adminTop: adminRect?.top || 0,
            adminHeight: adminRect?.height || 0,
            tableWidth: tableRect?.width || 0,
            documentScrollWidth: document.documentElement.scrollWidth,
            documentClientWidth: document.documentElement.clientWidth,
          }
        })
        assert(
          adminTabMetrics.activeTabText.includes('员工账号') &&
            adminTabMetrics.hasAdminSection &&
            adminTabMetrics.adminHeight > 0,
          `权限管理切换员工账号 tab 后应显示账号表: ${JSON.stringify(adminTabMetrics)}`
        )
        assert(
          adminTabMetrics.documentScrollWidth <=
            adminTabMetrics.documentClientWidth + 1,
          `权限管理员工账号 tab 出现横向溢出: ${JSON.stringify(adminTabMetrics)}`
        )
        const adminSearch = page.getByPlaceholder('搜员工')
        await adminSearch.fill('assistant')
        await adminSearch.press('Enter')
        await expectText(page, '命中 1/7 个员工账号')
        const filteredTableText = await page
          .locator('#permission-admins-panel .erp-business-data-table-card .ant-table-tbody')
          .innerText()
        assert(
          filteredTableText.includes('assistant-admin') &&
            !filteredTableText.includes('style-l1-admin'),
          `权限管理搜索结果不符合预期: ${filteredTableText}`
        )
        await adminSearch.fill('')
        await adminSearch.press('Enter')
        await accountStatus(page, '不限状态', 7).waitFor()
        await assertPaginationSizeChangerFocusStyle(page, {
          scenarioName: 'permission-center-desktop',
        })
        await assertShellRefreshButton(page, {
          scenarioName: 'permission-center-desktop',
          expectVisible: true,
        })
        await page.getByRole('button', { name: '刷新当前页' }).click()
        await expectText(page, '当前页面数据已刷新')
        await page.getByRole('button', { name: '创建员工账号' }).click()
        await expectText(page, '创建员工账号')
        await expectText(page, '初始密码')
        await expectText(page, '岗位')
        await expectText(page, '选择岗位')
        await assertAdminRoleModalLayout(page, {
          scenarioName: 'permission-center-create-modal',
          title: '创建员工账号',
        })
        await assertTextAbsent(page, '搜索菜单权限名称或路径')
        await page
          .locator('.erp-business-form-page:not([hidden])')
          .filter({ hasText: '创建员工账号' })
          .last()
          .getByRole('button', { name: '返回列表' })
          .click()
        await page.getByRole('row', { name: /assistant-admin/ }).click()
        await recordAction(page, '重置密码').click()
        const resetModal = page.getByRole('dialog', { name: '重置密码', exact: true })
        await expectText(resetModal, '业务助理')
        await expectText(resetModal, 'assistant-admin')
        await assertVisibleModalInputFocusStyle(page, {
          scenarioName: 'permission-center-reset-modal-focus',
          modalText: 'assistant-admin',
        })
        await resetModal.getByLabel('新密码', { exact: true }).fill('new-secret')
        await resetModal.getByRole('button', { name: '确认重置' }).click()
        const result = page.getByRole('dialog', { name: '重置成功' })
        await expectText(result, '密码已重置，所有设备已退出登录')
        await result.getByRole('button', { name: '完成' }).click()
        await result.waitFor({ state: 'hidden' })
        await (await employeeAction(page, '离职注销')).click()
        await expectText(page, '未完成的个人待办将退回原负责岗位')
        await expectText(page, '注销原因')
        await page
          .locator('.ant-modal-content')
          .filter({ hasText: '离职注销账号' })
          .last()
          .locator('textarea')
          .fill('员工离职')
        await page
          .locator('.ant-modal-content')
          .filter({ hasText: '离职注销账号' })
          .last()
          .getByRole('button', { name: '确认注销' })
          .click()
        await expectText(page, '账号已注销，1 项未完成待办已退回原岗位')
        const revokedRow = page.getByRole('row', { name: /assistant-admin/ })
        await expectText(revokedRow, '已注销')
        await expectText(revokedRow, '员工离职')
        await expectText(page, '不可恢复，如需使用请创建新账号')
        assert(await recordAction(page, '临时停用').isDisabled())
        const revokeButton = await employeeAction(page, '离职注销')
        assert.equal(
          await revokeButton.isDisabled(),
          true,
          '已注销账号不能再次执行注销或通过普通启停恢复'
        )
      },
    },
    {
      name: 'permission-center-account-toolbar',
      path: '/erp/system/permissions?tab=admins',
      auth: 'admin',
      viewport: { width: 1920, height: 818 },
      deviceScaleFactor: 2,
      themeMode: 'dark',
      verify: async (page) => {
        const panel = page.locator('#permission-admins-panel .erp-business-operation-panel')
        const search = panel.getByRole('textbox', { name: '搜索员工账号' })
        const all = accountStatus(page, '不限状态', 7)
        await all.waitFor()
        assert.equal(await all.getAttribute('aria-pressed'), 'true')
        for (const [label, count] of [
          ['启用', 5], ['临时停用', 1], ['已注销', 1], ['超级管理员', 1],
        ]) {
          await accountStatus(page, label, count).waitFor()
        }
        const { controls, panelHeight } = await panel.evaluate((root) => {
          const box = (element) => {
            const { x, y, width, height } = element.getBoundingClientRect()
            return { x, right: x + width, center: y + height / 2, height }
          }
          return {
            controls: [
              ...root.querySelectorAll('.erp-business-status-filters button'),
              root.querySelector('.erp-business-operation-panel__search'),
              root.querySelector('.erp-business-operation-panel__primary button'),
            ].map(box),
            panelHeight: root.querySelector('.erp-business-operation-panel__command').getBoundingClientRect().height,
          }
        })
        assert.equal(controls.length, 7)
        assert(Math.abs(panelHeight - Math.max(...controls.map(({ height }) => height)) - 10) <= 1,
          '紧凑查询行上下各留 5px，记录操作另起一行')
        for (const [i, control] of controls.entries()) {
          assert(Math.abs(control.center - controls[0].center) <= 1, '状态、搜索和创建应在同一水平线上')
          if (i) assert(control.x > controls[i - 1].right, '快捷状态在左、搜索居中、创建在右')
        }
        await panel.screenshot({ path: 'output/playwright/style-l1/permission-account-toolbar.png' })
        await accountStatus(page, '临时停用', 1).click()
        await expectText(page, '命中 1/7 个员工账号')
        await search.fill('assistant')
        await search.press('Enter')
        await expectText(page, '没有匹配的员工账号')
        await accountStatus(page, '不限状态', 1).waitFor()
        await page.getByRole('tab', { name: '岗位设置', exact: true }).click()
        await page.getByRole('tab', { name: '员工账号', exact: true }).click()
        assert.equal(await search.inputValue(), 'assistant')
        assert.equal(await accountStatus(page, '临时停用', 0).getAttribute('aria-pressed'), 'true')
        await panel.getByRole('button', { name: '清除搜索', exact: true }).click()
        await expectText(page, '命中 1/7 个员工账号')
        assert.equal(await accountStatus(page, '临时停用', 1).getAttribute('aria-pressed'), 'true')
        await accountStatus(page, '临时停用', 1).click()
        assert.equal(await all.getAttribute('aria-pressed'), 'true')
        await page.setViewportSize({ width: 390, height: 844 })
        await accountStatus(page, '超级管理员', 1).click()
        await expectText(page, '命中 1/7 个员工账号')
        await assertNoHorizontalOverflow(page, 'permission-center-account-toolbar')
        const clipped = await panel.evaluate((root) => {
          const bounds = root.getBoundingClientRect()
          return [...root.querySelectorAll('button, input')].some((node) => {
            const box = node.getBoundingClientRect()
            return box.width && (box.left < bounds.left - 1 || box.right > bounds.right + 1)
          })
        })
        assert.equal(clipped, false, '窄屏操作不得被面板裁切')
        await panel.screenshot({ path: 'output/playwright/style-l1/permission-account-toolbar-narrow.png' })
      },
    },
    {
      name: 'permission-center-account-record-actions',
      path: '/erp/system/permissions?tab=admins',
      auth: 'admin',
      adminProfile: { erp_preferences: { appearance: { accent: 'mauve', density: 'compact' } } },
      viewport: { width: 1920, height: 818 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const employees = [
          ['周文', 'boss', '管理层'], ['陈静', 'sales', '业务'], ['杨帆', 'purchase', '采购'],
          ['王林', 'warehouse', '仓库'], ['林岚', 'quality', '品质'], ['李敏', 'finance', '财务'],
          ['谢宁', 'pmc', 'PMC'], ['张伟', 'production', '生产'], ['钟云', 'engineering', '工程'],
        ]
        // 切到每页 100 条后仍有第二页，才能区分主动回首页和页码越界回退。
        while (employees.length < 101) {
          employees.push([`分页员工${employees.length + 1}`, 'sales', '业务'])
        }
        const admins = employees.map(([displayName, roleKey, roleName], i) => ({
          id: i + 1,
          username: `employee-${i + 1}`,
          display_name: displayName,
          phone: '',
          account_status: i === 2 ? 'suspended' : i === 3 ? 'revoked' : 'active',
          status_reason: i === 2 ? '休假' : i === 3 ? '离职' : '',
          roles: [{ role_key: roleKey, name: roleName }],
          permission_count: i === 3 ? 0 : 40 - (i % 10),
          is_super_admin: i === 0,
        }))
        await page.route('**/rpc/admin', async (route) => {
          const { method, id } = route.request().postDataJSON()
          if (method !== 'list') return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ admins }) } })
        })
      },
      verify: async (page) => {
        const panel = page.locator('#permission-admins-panel')
        const rows = panel.locator('tbody tr[data-row-key]')
        const row = (id) => panel.locator(`tr[data-row-key="${id}"]`)
        const edit = recordAction(page, '修改资料')
        const assertDisabledAction = async (name) => {
          const direct = recordAction(page, name)
          if (await direct.isVisible()) {
            assert(await direct.isDisabled(), `当前账号不可${name}`)
            return
          }
          await panel.getByRole('button', { name: /^更多操作/u }).click()
          const menu = page.getByRole('toolbar', { name: '更多操作', exact: true })
          assert(await menu.getByRole('button', { name, exact: true }).isDisabled(), `当前账号不可${name}`)
          await menu.press('Escape')
          await menu.waitFor({ state: 'hidden' })
        }
        await row(1).waitFor()
        assert.equal(await rows.count(), DEFAULT_BUSINESS_PAGE_SIZE)
        await expectText(page, '第 1-50 条 / 共 101 条')
        assert.equal(await panel.getByRole('columnheader', { name: '操作', exact: true }).count(), 0)
        assert.equal(await rows.getByRole('switch').count(), 0)
        assert(await edit.isDisabled())
        assert.equal(await row(2).evaluate((node) => node.offsetHeight), 42)
        await row(1).click()
        assert(await edit.isEnabled(), '超级管理员可以修改本人资料')
        for (const action of ['分配岗位', '重置密码', '临时停用', '离职注销']) {
          await assertDisabledAction(action)
        }
        await row(2).click()
        assert(await row(2).getByRole('radio').isChecked())
        assert(await recordAction(page, '分配岗位').isEnabled())
        await panel.screenshot({ path: 'output/playwright/style-l1/permission-employee-selection.png' })
        await panel.getByRole('button', { name: '清空已选' }).click()
        assert(await edit.isDisabled())
        await row(3).click()
        assert(await recordAction(page, '启用').isEnabled())
        await row(4).click()
        assert(await edit.isDisabled())
        await assertDisabledAction('离职注销')
        await panel.getByRole('button', { name: '下一页', exact: true }).click()
        await row(51).waitFor()
        await expectText(page, '第 51-100 条 / 共 101 条')
        assert.equal(await panel.getByRole('radio', { checked: true }).count(), 0)
        await row(51).click()
        assert(await edit.isEnabled())
        await panel.locator('.ant-pagination-options .ant-select').click()
        const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
        assert.deepEqual(await options.allTextContents(), BUSINESS_PAGE_SIZE_OPTIONS.map((size) => `${size} 条/页`))
        await options.getByText('100 条/页', { exact: true }).click()
        await expectText(page, '第 1-100 条 / 共 101 条')
        assert.equal(await rows.count(), 100)
        assert.equal(await panel.getByRole('radio', { checked: true }).count(), 0)
        assert(await edit.isDisabled(), '调整条数后即使原账号仍在本页，也应清除选择')
        await panel.getByRole('button', { name: '下一页', exact: true }).click()
        await row(101).click()
        assert.equal(await rows.count(), 1)
        await accountStatus(page, '临时停用', 1).click()
        await row(3).waitFor()
        assert(await edit.isDisabled(), '筛选不能保留不可见账号的操作')
        await panel.getByRole('button', { name: '表格工具' }).click()
        assert.equal(await page.getByRole('menuitem', { name: /导出/ }).count(), 0)
        await page.getByRole('menuitem', { name: /列设置/ }).click()
        const dialog = page.getByRole('dialog', { name: /^列设置/ })
        await dialog.getByRole('checkbox', { name: '手机号', exact: true }).uncheck()
        await dialog.getByRole('button', { name: /^完\s*成$/u }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(await panel.getByRole('columnheader', { name: '手机号' }).count(), 0)
        assert.equal(await rows.count(), 1)
      },
    },
    {
      name: 'permission-center-account-toolbar-restricted',
      path: '/erp/system/permissions?tab=admins',
      auth: 'admin',
      adminProfile: {
        is_super_admin: false,
        permissions: [PermissionCode.SYSTEM_ROLE_READ, PermissionCode.SYSTEM_PERMISSION_READ],
      },
      viewport: { width: 1366, height: 768 },
      verify: async (page) => {
        await expectText(page, '无权查看员工账号')
        const group = page.getByRole('group', { name: '账号状态', exact: true })
        assert.equal(await group.locator('.erp-filter-chip__count').count(), 0)
        assert.equal(await group.getByRole('button', { disabled: true }).count(), 5)
        assert(await page.getByRole('textbox', { name: '搜索员工账号' }).isDisabled())
        assert(await page.getByRole('button', { name: '创建员工账号' }).isDisabled())
        assert.equal(await page.getByRole('group', { name: '当前记录操作' }).count(), 0)
        assert.equal(await page.getByRole('button', { name: '表格工具' }).count(), 0)
      },
    },
    {
      name: 'permission-center-employee-forms',
      path: '/erp/system/permissions?tab=admins',
      auth: 'admin',
      adminProfile: { erp_preferences: { appearance: { accent: 'mauve', density: 'compact' } } },
      viewport: { width: 1920, height: 818 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const editor = page.locator('.erp-business-form-page:visible')
        const button = (name) => editor.getByRole('button', { name, exact: true })
        const name = editor.locator('input[autocomplete=name]')
        const phone = editor.locator('input[inputmode=tel]')
        const assistant = page.getByRole('row', { name: /assistant-admin/u })
        const changes = []
        page.on('request', (request) => {
          if (!request.url().endsWith('/rpc/admin') || request.method() !== 'POST') return
          const { method, params } = request.postDataJSON()
          if (method === 'create') changes.push({ method, username: params.username })
          if (method === 'set_profile') changes.push({ method, id: params.id, cleared: params.phone === '' })
        })
        const assertEditor = async (groups) => {
          await button('返回列表').waitFor()
          await assertBusinessFormPage(page, editor)
          const layout = await editor.evaluate((root) => {
            const body = root.querySelector('.erp-business-form-page__body')
            const fields = [...root.querySelectorAll('[data-form-section]')]
            const widths = [...root.querySelectorAll('.ant-form-item')].map((item) => item.offsetWidth)
            return {
              sections: fields.map((field) => field.dataset.formSection),
              widths,
              overflow: body.scrollWidth - body.clientWidth,
              nav: Boolean(root.querySelector('.erp-business-form-page__navigation')),
            }
          })
          assert.deepEqual(layout.sections, groups)
          assert.equal(layout.nav, groups.length >= 2)
          if (layout.nav) {
            const nav = editor.getByRole('navigation', { name: '表单分区' })
            if (page.viewportSize().width < 768) await nav.getByRole('combobox', { name: '跳转到' }).waitFor()
            else assert.deepEqual(await nav.getByRole('button').allTextContents(), groups)
          }
          assert(layout.overflow <= 1 && layout.widths.every((x) => x >= 180 && x <= 680), JSON.stringify(layout))
        }
        const assertFocus = async (field) => {
          const input = await field.elementHandle()
          try {
            await page.waitForFunction((node) => node === document.activeElement, input)
          } finally {
            await input.dispose()
          }
        }
        await page.getByRole('button', { name: '创建员工账号', exact: true }).click()
        await assertEditor(['员工资料', '登录与岗位'])
        const initialPassword = editor.getByLabel('初始密码', { exact: true })
        assert.equal(await initialPassword.getAttribute('data-bwignore'), 'true')
        assert.equal(await initialPassword.getAttribute('autocomplete'), 'new-password')
        await editor.screenshot({ path: `${outputDir}/permission-employee-create.png` })
        await button('创建').click()
        await expectText(editor, '请输入员工姓名')
        await assertFocus(name)
        await name.fill('业务助理')
        await expectText(editor, '发现 1 个同名账号')
        await editor.getByText('请输入员工姓名', { exact: true }).waitFor({ state: 'hidden' })
        await page.setViewportSize({ width: 390, height: 790 })
        await assertEditor(['员工资料', '登录与岗位'])
        await editor.screenshot({ path: `${outputDir}/permission-employee-narrow.png` })
        await closeBusinessFormPage(page, editor)
        await page.setViewportSize({ width: 1920, height: 818 })
        await assistant.click()
        await recordAction(page, '修改资料').click()
        await assertEditor(['员工资料'])
        assert.equal(await name.inputValue(), '业务助理')
        assert.equal(await phone.inputValue(), '13900139000')
        await editor.screenshot({ path: `${outputDir}/permission-employee-profile.png` })
        await phone.fill('123')
        await button('保存资料').click()
        await expectText(editor, '请输入有效手机号')
        await assertFocus(phone)
        assert.deepEqual(changes, [])
        await phone.fill('')
        await button('保存资料').click()
        await editor.waitFor({ state: 'hidden' })
        await expectText(assistant, '未录入')
        assert.deepEqual(changes, [{ method: 'set_profile', id: 2, cleared: true }])
        await page.getByRole('row', { name: /purchase-employee/u }).dblclick()
        assert.equal(await name.inputValue(), '采购专员')
        assert.equal(await phone.inputValue(), '13900139001')
        await closeBusinessFormPage(page, editor)
        await page.getByRole('button', { name: '创建员工账号', exact: true }).click()
        assert.equal(await name.inputValue(), '')
        await name.fill('测试员工')
        await setERPFormDisplay(page, 'section')
        const tabs = editor.getByRole('tablist', { name: '表单页签' })
        await tabs.waitFor()
        assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['员工资料', '登录与岗位'])
        const username = editor.locator('input[autocomplete=username]')
        assert.equal(await username.isVisible(), false)
        await editor.screenshot({ path: `${outputDir}/permission-employee-tabs.png` })
        await button('创建').click()
        await assertFocus(username)
        assert.equal(changes.length, 1, '隐藏分区未填完整时不得创建账号')
        await username.fill('test_employee')
        await tabs.getByRole('tab', { name: /员工资料/u }).click()
        assert.equal(await name.inputValue(), '测试员工')
        await tabs.getByRole('tab', { name: /登录与岗位/u }).click()
        assert.equal(await username.inputValue(), 'test_employee')
        await editor.locator('input[autocomplete=new-password]').fill('fixture-only-19')
        await button('创建').click()
        await editor.waitFor({ state: 'hidden' })
        assert.equal(changes.length, 2)
        assert.deepEqual(changes[1], { method: 'create', username: 'test_employee' })
      },
    },
    {
      name: 'permission-center-dialog-layout',
      path: '/erp/system/permissions?tab=admins',
      auth: 'admin',
      adminProfile: { erp_preferences: { appearance: { accent: 'mauve', density: 'compact' } } },
      viewport: { width: 1600, height: 850 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const dialog = page.getByRole('dialog')
        const measure = async (label, narrow = false) => {
          await dialog.waitFor()
          await waitForFiniteAnimations(page)
          if (!label.startsWith('review')) await assertAntdModalCentered(page, dialog, label)
          await dialog.screenshot({ path: `output/playwright/style-l1/permission-${label}.png` })
          const geometry = await dialog.evaluate((node) => {
            const rect = node.getBoundingClientRect()
            const header = node.querySelector('.ant-modal-header, .ant-drawer-header')
            const body = node.querySelector('.ant-modal-body, .ant-drawer-body')
            const footer = node.querySelector('.ant-modal-footer, .ant-drawer-footer')
            const buttons = [...footer.querySelectorAll('button')].map((btn) => btn.getBoundingClientRect())
            return {
              business: Boolean(node.matches('.erp-business-action-modal, .ant-drawer-content')),
              bodyOverflow: body.scrollWidth - body.clientWidth,
              clipped: rect.left < -1 || rect.top < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1,
              separate: header.getBoundingClientRect().bottom <= body.getBoundingClientRect().top + 1 &&
                body.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1,
              actionsFit: buttons.every((button) => button.left >= rect.left && button.right <= rect.right + 1 &&
                button.top >= rect.top && button.bottom <= rect.bottom + 1),
              splitFooter: buttons.at(-1).left - buttons[0].right,
            }
          })
          assert(geometry.business && geometry.separate && geometry.actionsFit &&
            !geometry.clipped && geometry.bodyOverflow <= 1, `${label} ${JSON.stringify(geometry)}`)
          if (label.startsWith('review')) {
            assert(geometry.splitFooter > 12, '继续编辑靠左，确认保存靠右')
          }
          if (narrow) await assertNoHorizontalOverflow(page, label)
        }
        const close = async (text) => {
          const footer = dialog.locator('.ant-modal-footer, .ant-drawer-footer')
          await footer.getByRole('button', { name: text, exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
        }
        await page.getByRole('row', { name: /assistant-admin/u }).click()
        for (const [action, label] of [
          ['分配岗位', 'assignment'], ['重置密码', 'reset'],
          ['临时停用', 'disable'], ['离职注销', 'revoke'],
        ]) {
          await (await employeeAction(page, action)).click()
          await measure(label)
          if (label === 'assignment') {
            const assignment = page.getByRole('dialog', { name: /分配岗位：/u })
            await assignment.locator('.ant-select-selection-item-remove').first().click()
            await assignment.getByRole('button', { name: '取消', exact: true }).click()
            await page.getByRole('button', { name: '继续编辑', exact: true }).click()
            await page.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
            assert.equal(await assignment.locator('.ant-select-selection-item').count(), 0)
            await assignment.getByRole('button', { name: '取消', exact: true }).click()
            await page.getByRole('button', { name: '放弃修改', exact: true }).click()
            await assignment.waitFor({ state: 'hidden' })
            await recordAction(page, action).click()
            await assignment.locator('.ant-select-selection-item').filter({ hasText: '业务' }).waitFor()
          }
          await close('取消')
        }
        await page.getByRole('tab', { name: '审批责任', exact: true }).click()
        await editApproval(page, page.getByRole('row', { name: /销售订单审批/ }))
        await dialog.getByRole('radio', { name: '按金额审批', exact: true }).check()
        await expectText(dialog, '尚未选择岗位')
        await measure('approval')
        await page.setViewportSize({ width: 390, height: 790 })
        await measure('approval-narrow', true)
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        await page.getByRole('button', { name: '放弃调整', exact: true }).click()
        await page.locator('.ant-modal:visible').first().waitFor({ state: 'hidden' })
        await page.setViewportSize({ width: 1600, height: 850 })
        await page.getByRole('tab', { name: '岗位设置', exact: true }).click()
        for (const [trigger, label] of [
          [/^配置数据范围$/u, 'scope'], [/^查看敏感字段$/u, 'sensitive'], [/^关联账号/u, 'associated'],
        ]) {
          await page.getByRole('button', { name: trigger }).click()
          await measure(label)
          await close('关闭')
        }
        await page.getByRole('checkbox', { name: '查看财务结算字段', exact: true }).click()
        await page.getByRole('button', { name: '保存岗位设置', exact: true }).click()
        await measure('review')
        await page.setViewportSize({ width: 390, height: 660 })
        await measure('review-narrow', true)
        await close('继续编辑')
      },
    },
    {
      name: 'permission-center-admin-dialogs',
      path: '/erp/system/permissions',
      auth: 'admin',
      viewport: { width: 1486, height: 1058 },
      verify: async (page) => {
        await expectHeading(page, '权限管理')
        await page.getByRole('tab', { name: /员工账号/u }).click()
        await accountStatus(page, '不限状态', 7).waitFor()
        assert.equal(
          await page
            .getByText(
              '操作记录归属实际登录账号。新账号分配岗位后才能进入业务页面；多岗位权限合并，仍受公司设置和业务状态限制。',
              { exact: true }
            )
            .count(),
          0
        )
        assert.equal(
          await page
            .locator('.erp-admin-content')
            .getAttribute('data-permission-workspace'),
          null,
          '离开岗位工作区后应恢复员工列表的滚动边界'
        )
        await page.setViewportSize({ width: 1000, height: 640 })

        await page.getByRole('button', { name: '创建员工账号' }).click()
        const createModal = page
          .locator('.erp-business-form-page:not([hidden])')
          .filter({ hasText: '创建员工账号' })
          .last()
        await expectText(createModal, '初始密码')
        await expectText(createModal, '操作记录归属此登录账号。')
        await expectText(
          createModal,
          '分配岗位后才能进入业务页面；多岗位权限合并，仍受公司设置和业务状态限制。'
        )
        await assertAdminRoleModalLayout(page, {
          scenarioName: 'permission-center-admin-dialogs-create',
          title: '创建员工账号',
        })
        const editorScrolling = await createModal.evaluate((editor) => {
          const body = editor.querySelector('.erp-business-form-page__body')
          const scrollOwners = []
          for (let node = body; node; node = node.parentElement) {
            if (
              /auto|scroll/.test(getComputedStyle(node).overflowY) &&
              node.scrollHeight > node.clientHeight + 1
            ) {
              scrollOwners.push(node.className)
            }
          }
          return {
            scrollOwners,
            outerOverflow: getComputedStyle(
              editor.closest('.erp-admin-content')
            ).overflowY,
          }
        })
        assert.equal(
          editorScrolling.outerOverflow,
          'hidden',
          JSON.stringify(editorScrolling)
        )
        assert(
          editorScrolling.scrollOwners.length <= 1,
          JSON.stringify(editorScrolling)
        )
        await closeBusinessFormPage(page, createModal)
        await page.setViewportSize({ width: 1486, height: 1058 })

        const assistantRow = page.getByRole('row', { name: /assistant-admin/ })
        await assistantRow.getByRole('radio').check()
        await recordAction(page, '分配岗位').click()
        const roleModal = page
          .locator('.ant-modal-content')
          .filter({ hasText: '分配岗位：业务助理（assistant-admin）' })
          .last()
        await expectText(
          roleModal,
          '分配岗位后才能进入业务页面；多岗位权限合并，仍受公司设置和业务状态限制。'
        )
        assert.equal(
          await roleModal.locator('.ant-alert').count(),
          0,
          '普通岗位说明不应使用 Alert 卡片'
        )
        await roleModal.locator('.ant-modal-footer button').first().click()

        await assistantRow.dblclick()
        const phoneModal = page
          .locator('.erp-business-form-page:not([hidden])')
          .filter({ hasText: '修改资料：业务助理（assistant-admin）' })
          .last()
        await phoneModal.locator('input[inputmode="tel"]').fill('13700137000')
        await assertBusinessFormPage(page, phoneModal)
        await phoneModal.getByRole('button', { name: '返回列表' }).click()
        await page
          .getByRole('button', { name: '继续编辑', exact: true })
          .click()
        await page.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
        assert.equal(
          await phoneModal.locator('input[inputmode="tel"]').inputValue(),
          '13700137000'
        )
        await closeBusinessFormPage(page, phoneModal)

        await recordAction(page, '重置密码').click()
        const resetModal = page.getByRole('dialog', { name: '重置密码', exact: true })
        await expectText(resetModal, '业务助理')
        await expectText(resetModal, 'assistant-admin')
        await assertVisibleModalInputFocusStyle(page, {
          scenarioName: 'permission-center-admin-dialogs-reset',
          modalText: 'assistant-admin',
        })
        await resetModal.getByLabel('新密码', { exact: true }).fill('new-secret')
        await resetModal.getByRole('button', { name: '确认重置' }).click()
        const result = page.getByRole('dialog', { name: '重置成功' })
        await expectText(result, '密码已重置，所有设备已退出登录')
        await result.getByRole('button', { name: '完成' }).click()
        await result.waitFor({ state: 'hidden' })

        await recordAction(page, '临时停用').click()
        const statusModal = page
          .locator('.ant-modal-content')
          .filter({ hasText: '临时停用账号' })
          .last()
        await expectText(statusModal, '将立即无法继续访问后台')
        await statusModal.locator('.ant-modal-footer button').first().click()

        await (await employeeAction(page, '离职注销')).click()
        const revokeModal = page
          .locator('.ant-modal-content')
          .filter({ hasText: '离职注销账号' })
          .last()
        await expectText(revokeModal, '未完成的个人待办将退回原负责岗位')
        await revokeModal.locator('textarea').fill('员工离职')
        await revokeModal.getByRole('button', { name: '确认注销' }).click()
        await expectText(page, '账号已注销，1 项未完成待办已退回原岗位')

        const revokedRow = page.getByRole('row', { name: /assistant-admin/ })
        await expectText(revokedRow, '已注销')
        assert.equal(
          await (await employeeAction(page, '离职注销')).isDisabled(),
          true,
          '已注销账号不能重复注销'
        )
        await assertNoHorizontalOverflow(
          page,
          'permission-center-admin-dialogs'
        )
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-admin-dialogs.png',
          fullPage: false,
        })
      },
    },
    {
      name: 'permission-center-role-navigation-desktop',
      path: '/erp/system/permissions?tab=navigation',
      auth: 'admin',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => verifyCurrentRoleNavigation(page),
    },
    {
      name: 'permission-center-navigation-mobile-dark',
      path: '/erp/system/permissions?tab=navigation',
      auth: 'admin',
      themeMode: 'dark',
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      verify: async (page) =>
        verifyCurrentRoleNavigation(page, { mobile: true }),
    },
  ]
}
