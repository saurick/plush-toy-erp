import assert from 'node:assert/strict'
import path from 'node:path'
import { buildWorkflowTaskBoardMock } from '../../src/mocks/workflowTaskBoardMock.mjs'
import { createMobileTouchSession } from './mobileGestureAssertions.mjs'
import {
  chooseMobileTaskDisplay,
  mobileSearchPage,
  submitMobileListSearch,
} from './mobileListSearchActions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'

const productName = '图片预览模拟长耳兔抱枕（可拆卸围巾礼盒款）'
const auxiliaryProductName = '图片预览模拟小鹿'
const previewButtonName = `查看${productName}大图`
const stageSelector = '.erp-business-image-preview__stage'
const mobilePermissions = [
  'mobile.engineering.access',
  'workflow.task.read',
  'product.read',
]
const fixture = {
  id: 990001,
  version: 1,
  task_code: 'STYLE-L1-PREVIEW-001',
  task_name: '核对图片预览样品',
  task_group: 'engineering_check',
  task_status_key: 'blocked',
  blocked_reason: '等待确认样品颜色',
  owner_role_key: 'engineering',
  source_type: 'sales_order',
  source_no: 'SO-PREVIEW-001',
  created_at: 1_900_000_000,
  updated_at: 1_900_000_000,
  payload: {},
  display_context: {
    available: true,
    source_no: 'SO-PREVIEW-001',
    items: [
      {
        kind: 'product',
        product_id: 7,
        image_attachment_id: 8801,
        name: productName,
        code: 'PRODUCT-7',
      },
      {
        kind: 'product',
        product_id: 8,
        has_product_images: true,
        name: auxiliaryProductName,
        code: 'PRODUCT-8',
      },
    ],
  },
}

async function installPreviewImage(page, { includeSecondary = false } = {}) {
  await page.route('**/rpc/workflow', async (route) => {
    const body = route.request().postDataJSON()
    if (body.method !== 'get_task_board') {
      return route.fallback()
    }
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id: body.id,
        result: {
          code: 0,
          message: '',
          data: buildWorkflowTaskBoardMock({
            tasks: [fixture],
            params: body.params,
            snapshotAt: 1_800_000_000,
          }),
        },
      },
    })
  })
  // A large raster makes fit, zoom and drag observable without depending on customer media.
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 900
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#d5e5d9'
    ctx.fillRect(0, 0, 1000, 900)
    ctx.fillStyle = '#748f80'
    for (let y = 0; y < 900; y += 100) {
      for (let x = 0; x < 1000; x += 100) {
        ctx.fillRect(x + 20, y + 20, 60, 60)
      }
    }
    return canvas.toDataURL('image/png').split(',')[1]
  })
  page.__previewProbe = {
    reads: [],
    albumReads: [],
    fail: false,
    corrupt: false,
    hold: false,
    release: null,
  }
  const attachments = [
    { id: 8801, owner_id: 7, slot_key: 'primary' },
    { id: 8802, owner_id: 8, slot_key: 'secondary' },
  ]
  if (includeSecondary) attachments.push({ id: 8803, owner_id: 7, slot_key: 'secondary' })
  await page.route('**/rpc/attachment', async (route) => {
    const body = route.request().postDataJSON()
    const probe = page.__previewProbe
    if (body.method === 'list_attachments' && body.params.owner_type === 'product' && [7, 8].includes(body.params.owner_id)) {
      const ownerID = body.params.owner_id
      probe.albumReads.push(ownerID)
      return route.fulfill({
        json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: {
          attachments: attachments.filter((item) => item.owner_id === ownerID).map((item) => ({
            ...item, owner_type: 'product', attachment_type: 'product_image', mime_type: 'image/png',
          })),
        } } },
      })
    }
    if (body.method !== 'download_attachment') return route.fallback()
    const attachment = attachments.find((item) => item.id === body.params.id)
    if (!attachment) return route.fallback()
    probe.reads.push(body.params.variant || 'original')
    const original = !body.params.variant
    const failed = original && probe.fail
    const content = original && probe.corrupt ? 'bm90LWFuLWltYWdl' : image
    if (original && probe.hold) {
      await new Promise((resolve) => {
        probe.release = resolve
      })
    }
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id: body.id,
        result: {
          code: failed ? 40010 : 0,
          message: failed ? '图片暂不可用' : '',
          data: failed
            ? {}
            : {
                attachment: {
                  id: attachment.id,
                  owner_type: 'product',
                  owner_id: attachment.owner_id,
                  mime_type: 'image/png',
                  content_base64: content,
                },
              },
        },
      },
    })
  })
}

async function waitImage(page) {
  await page.waitForFunction(
    (selector) =>
      document.querySelector(`${selector} img`)?.naturalWidth === 1000,
    stageSelector
  )
}

async function closePreview(page, button, { escape = false } = {}) {
  const close = page.getByRole('button', { name: '关闭图片预览', exact: true })
  if (escape) await close.press('Escape')
  else await close.click()
  await page.locator(stageSelector).waitFor({ state: 'detached' })
  assert.equal(
    await button.evaluate((node) => node === document.activeElement),
    true,
    '关闭后焦点返回原图按钮'
  )
}

async function assertLinkedItemsPreviewStability(page) {
  await page.getByRole('button', { name: '查看2 款产品', exact: true }).click()
  const association = page.locator('.erp-task-linked-items-modal')
  const thumbnail = association.getByRole('button', { name: previewButtonName, exact: true })
  await thumbnail.waitFor()
  await waitForFiniteAnimations(page)

  const text = association.locator('.erp-task-identity__item').first()
  const before = await text.boundingBox()
  await thumbnail.click()
  await waitImage(page)
  const during = await text.boundingBox()
  await closePreview(page, thumbnail)
  const after = await text.boundingBox()
  for (const box of [during, after]) {
    assert.ok(
      before && box && ['x', 'y', 'width', 'height'].every((key) => Math.abs(box[key] - before[key]) <= 1),
      `打开和关闭大图时，关联产品文字位置与尺寸应保持稳定: ${JSON.stringify({ before, during, after })}`
    )
  }
  await assertAuxiliaryOnlyPreview(page, association)
}

async function assertAuxiliaryOnlyPreview(page, association) {
  const trigger = association.getByRole('button', { name: `查看产品图：${auxiliaryProductName}`, exact: true })
  await trigger.waitFor()
  assert.equal(await trigger.locator('img').count(), 0, '辅图不替代主图缩略图')
  assert.equal(page.__previewProbe.albumReads.includes(8), false, '相册仅在打开时读取')
  await trigger.click()
  await waitImage(page)
  await page.getByText('辅图 · 1 / 1 张', { exact: true }).waitFor()
  await closePreview(page, trigger)
  assert.equal(await association.isVisible(), true, '关闭相册保留关联产品列表')
}

async function assertPreview(
  page,
  button,
  outputDir,
  name,
  { touch = false } = {}
) {
  await button.scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => ({ url: location.href, y: scrollY }))
  const details = page.locator(
    '.erp-task-action-drawer:visible, [data-testid="mobile-task-detail-screen"]'
  )
  const detailCount = await details.count()
  const readsBefore = page.__previewProbe.reads.filter(
    (v) => v === 'original'
  ).length
  await button.focus()
  if (touch) {
    await button.tap()
  } else await button.press('Enter')
  await waitImage(page)
  assert.equal(await details.count(), detailCount, '点图不改变任务详情')
  assert.equal(
    page.__previewProbe.reads.filter((v) => v === 'original').length,
    readsBefore + 1
  )
  const dialog = page.getByRole('dialog', {
    name: `${productName}图片预览`,
    exact: true,
  })
  await dialog.waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const preview = document.querySelector(
      '.erp-business-image-preview .ant-image-preview'
    )
    return (
      preview &&
      getComputedStyle(preview).transform === 'none' &&
      getComputedStyle(preview).opacity === '1'
    )
  })
  await dialog
    .getByRole('button', { name: '关闭图片预览', exact: true })
    .hover()
  const help = dialog.getByRole('button', { name: '查看看图操作帮助', exact: true })
  assert.equal(await help.getAttribute('aria-expanded'), 'false', '看图帮助默认收起')
  const footerBeforeHelp = await dialog.locator('.erp-business-image-preview__footer').boundingBox()
  await help.click()
  if (touch) {
    await page
      .getByText('双指缩放 · 放大后拖动', { exact: true })
      .waitFor({ state: 'visible' })
  } else {
    await page.getByText('滚轮缩放 · 拖动查看', { exact: true }).waitFor({ state: 'visible' })
  }
  const footerWithHelp = await dialog.locator('.erp-business-image-preview__footer').boundingBox()
  assert.ok(Math.abs(footerBeforeHelp.height - footerWithHelp.height) <= 1, '按需帮助不增加底栏高度')
  await help.press('Escape')
  assert.equal(await help.getAttribute('aria-expanded'), 'false')
  assert.equal(await dialog.isVisible(), true, 'Escape 先关闭帮助，保留图片预览')
  await page.screenshot({ path: path.join(outputDir, `${name}-open.png`) })
  assert.equal(
    await dialog.locator('button, summary').count(),
    5,
    '预览保留关闭、缩放和按需帮助'
  )
  const geometry = await page.evaluate((selector) => {
    const rect = document.querySelector(selector).getBoundingClientRect()
    const image = document
      .querySelector(`${selector} img`)
      .getBoundingClientRect()
    const header = document
      .querySelector('.erp-business-image-preview__header')
      .getBoundingClientRect()
    const footer = document
      .querySelector('.erp-business-image-preview__footer')
      .getBoundingClientRect()
    const buttons = Array.from(
      document.querySelectorAll('.erp-business-image-preview button, .erp-business-image-preview summary')
    ).filter((el) => el.getBoundingClientRect().width > 0)
    return {
      stageTop: rect.top,
      stageBottom: rect.bottom,
      headerBottom: header.bottom,
      footerTop: footer.top,
      footerHeight: footer.height,
      imageWidth: image.width,
      stageWidth: rect.width,
      buttons: buttons.map((el) => ({
        w: el.getBoundingClientRect().width,
        h: el.getBoundingClientRect().height,
      })),
    }
  }, stageSelector)
  assert.ok(
    geometry.headerBottom <= geometry.stageTop &&
      geometry.stageBottom <= geometry.footerTop,
    JSON.stringify(geometry)
  )
  assert.ok(geometry.imageWidth <= geometry.stageWidth)
  assert.ok(geometry.footerHeight <= 72, JSON.stringify(geometry))
  assert.ok(
    geometry.buttons.every((box) => box.w >= 44 && box.h >= 44),
    JSON.stringify(geometry)
  )
  const img = page.locator(`${stageSelector} img`)
  const initial = await img.getAttribute('style')
  await dialog.getByRole('button', { name: '放大图片', exact: true }).click()
  await page.waitForFunction(
    ({ selector, initial }) =>
      document.querySelector(`${selector} img`).getAttribute('style') !==
      initial,
    { selector: stageSelector, initial }
  )
  assert.equal(
    await dialog
      .getByRole('button', { name: '缩小图片', exact: true })
      .isEnabled(),
    true
  )
  await dialog.getByRole('button', { name: '适应屏幕', exact: true }).click()
  await page.waitForFunction(
    ({ selector, initial }) =>
      document.querySelector(`${selector} img`).getAttribute('style') ===
      initial,
    { selector: stageSelector, initial }
  )
  if (touch) {
    const cdp = page.__previewTouchSession
    const box = await img.boundingBox()
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const points = (distance) => [
      { id: 1, x: cx - distance, y: cy },
      { id: 2, x: cx + distance, y: cy },
    ]
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: points(35),
    })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: points(90),
    })
    await page.waitForFunction(
      (selector) =>
        new DOMMatrix(
          getComputedStyle(document.querySelector(`${selector} img`)).transform
        ).a > 1.5,
      stageSelector
    )
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ id: 1, x: cx, y: cy }],
    })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ id: 1, x: cx + 45, y: cy + 25 }],
    })
    await page.waitForFunction(
      (selector) =>
        Math.abs(
          new DOMMatrix(
            getComputedStyle(
              document.querySelector(`${selector} img`)
            ).transform
          ).e
        ) > 10,
      stageSelector
    )
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
  } else {
    await img.hover()
    await page.mouse.wheel(0, -120)
    await page.waitForFunction(
      (selector) =>
        new DOMMatrix(
          getComputedStyle(document.querySelector(`${selector} img`)).transform
        ).a > 1,
      stageSelector
    )
    await page.mouse.down()
    const box = await img.boundingBox()
    await page.mouse.move(
      box.x + box.width / 2 + 60,
      box.y + box.height / 2 + 30
    )
    await page.waitForFunction(
      (selector) =>
        Math.abs(
          new DOMMatrix(
            getComputedStyle(
              document.querySelector(`${selector} img`)
            ).transform
          ).e
        ) > 10,
      stageSelector
    )
    await page.mouse.up()
  }
  for (let i = 0; i < 7; i += 1) {
    await page.keyboard.press('Tab')
    assert.equal(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
      true,
      'Tab 焦点不得离开预览'
    )
  }
  await closePreview(page, button, { escape: !touch })
  assert.deepEqual(
    await page.evaluate(() => ({ url: location.href, y: scrollY })),
    before,
    '关闭后保留地址和滚动位置'
  )
}

export function createTaskImagePreviewScenarios({
  outputDir,
  customerRuntimeEffectiveSession,
}) {
  const common = {
    auth: 'admin',
    customerKey: 'yoyoosun',
    effectiveSession: customerRuntimeEffectiveSession,
    workflowTaskFixtures: [fixture],
    beforeNavigate: installPreviewImage,
  }
  const mobile = {
    ...common,
    path: '/m/engineering/tasks?keyword=图片预览',
    adminProfile: {
      id: 1,
      username: 'style-l1-image-preview',
      is_super_admin: false,
      roles: [{ role_key: 'engineering', name: '工程' }],
      permissions: mobilePermissions,
      menus: [],
    },
    effectiveSession: {
      ...customerRuntimeEffectiveSession,
      roles: ['engineering'],
      workPools: ['engineering'],
      actions: mobilePermissions,
      workflow_visible_owner_role_keys_by_capability: {
        'workflow.task.read': ['engineering'],
      },
    },
    viewport: { width: 390, height: 844 },
    themeMode: 'dark',
  }
  const sourceNo = 'SKPREVIEWOVERSEAS202601000000000000000000000000993'
  const comparisonPermissions = ['mobile.finance.access', 'workflow.task.read', 'product.read']
  const financeMobile = {
    ...mobile,
    path: '/m/finance/tasks',
    adminProfile: { ...mobile.adminProfile, display_name: '财务经办', roles: [{ role_key: 'finance' }], permissions: comparisonPermissions },
    effectiveSession: {
      ...mobile.effectiveSession,
      roles: ['finance'],
      workPools: ['finance'],
      actions: comparisonPermissions,
      workflow_visible_owner_role_keys_by_capability: { 'workflow.task.read': ['finance'] },
    },
  }
  const comparisonTask = {
    ...fixture,
    task_name: '收付款执行交接',
    task_group: 'finance_payment_execution',
    owner_role_key: 'finance',
    source_type: 'finance_payment',
    source_id: 993,
    source_no: sourceNo,
    due_at: 1_900_086_400,
    assignee_id: 1,
    discovery: { assignee_name: '财务经办' },
    display_context: {
      ...fixture.display_context,
      source_no: sourceNo,
      items: fixture.display_context.items.map((item) => ({ ...item, order_no: 'SOPREVIEWLONG202600000000000000000000001' })),
    },
  }
  const prototypeSource = 'PAY-DEMO-001'
  const prototypeDue = '2026-12-02T17:00:00+08:00'
  const prototypeCreated = Date.parse('2026-11-30T10:00:00+08:00') / 1000
  const prototypeTask = {
    ...comparisonTask,
    source_id: 994,
    source_no: prototypeSource,
    task_code: 'F-PAYMENT-POST',
    task_name: '财务确认已审批的实际收付款',
    task_status_key: 'ready',
    blocked_reason: '',
    created_at: prototypeCreated,
    updated_at: prototypeCreated,
    due_at: Date.parse(prototypeDue) / 1000,
    discovery: { stage_key: 'payment', assignee_name: '模拟财务员 A' },
    display_context: {
      available: true,
      source_no: prototypeSource,
      items: comparisonTask.display_context.items.map((item, index) => ({
        ...item,
        ...(index === 0
          ? { name: '模拟柔绒小熊 28cm', code: 'SIM-PROD-BEAR-202612-DEMO-00000001' }
          : { name: '模拟长耳兔 32cm', code: 'SIM-PROD-RABBIT-202612-DEMO-00000002' }),
        order_no: 'SIM-SO-202612-DEMO-000000000000000001',
      })),
    },
  }
  return [
    {
      ...common,
      name: 'business-split-image-preview',
      path: '/erp/task-board?q=图片预览',
      viewport: { width: 1920, height: 1080 },
      beforeNavigate: (page) => installPreviewImage(page, { includeSecondary: true }),
      verify: async (page) => {
        await page.getByRole('button', { name: '分栏', exact: true }).first().click()
        const left = page.locator('.erp-split-pane--left')
        const right = page.locator('.erp-split-pane--right')
        const button = left.getByRole('button', { name: `查看${fixture.source_no}的 2 款产品图片`, exact: true })
        await button.click()
        const dialog = page.getByRole('dialog', { name: `${productName}图片预览`, exact: true })
        await dialog.waitFor()
        await waitImage(page)
        await waitForFiniteAnimations(page)
        const region = await left.boundingBox()
        const preview = await dialog.boundingBox()
        assert.ok(preview.x >= region.x - 1 && preview.y >= region.y - 1 && preview.x + preview.width <= region.x + region.width + 1 && preview.y + preview.height <= region.y + region.height + 1, JSON.stringify({ region, preview }))
        assert.equal(await dialog.getAttribute('aria-modal'), 'false')
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor()
        await page.keyboard.press('ArrowRight')
        const secondPhoto = dialog.getByText('辅图 · 2 / 2 张', { exact: true })
        await secondPhoto.waitFor({ timeout: 5000 })
        const picker = right.getByRole('combobox', { name: '选择右栏页面' })
        await picker.click()
        await page.locator('.ant-select-dropdown:visible').getByText('任务管理', { exact: true }).click()
        await picker.focus()
        await page.keyboard.press('ArrowLeft')
        assert.equal(await secondPhoto.isVisible(), true, '另一栏的方向键不切换当前图片')
        await dialog.locator(`${stageSelector} img`).click()
        await page.keyboard.press('ArrowLeft')
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor({ timeout: 5000 })
        await picker.focus()
        await dialog.getByRole('button', { name: '关闭图片预览', exact: true }).evaluate((node) => node.click())
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(await picker.evaluate((node) => document.activeElement === node), true, '关闭另一栏图片不能抢走当前焦点')
        assert.equal(await left.getAttribute('inert'), null)
        await button.click()
        await closePreview(page, button, { escape: true })
      },
    },
    {
      ...common,
      name: 'task-image-preview-desktop',
      path: '/erp/task-board?q=图片预览',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const button = page
          .getByRole('button', { name: previewButtonName, exact: true })
          .first()
        await button.waitFor()
        assert.equal(
          page.__previewProbe.reads.includes('original'),
          false,
          '打开预览前不请求原图'
        )
        await assertPreview(
          page,
          button,
          outputDir,
          'task-image-preview-desktop'
        )
        await page
          .getByRole('button', {
            name: '查看核对图片预览样品详情',
            exact: true,
          })
          .click()
        const drawer = page.locator('.erp-task-action-drawer:visible')
        await drawer.waitFor()
        await assertPreview(
          page,
          drawer.getByRole('button', { name: previewButtonName, exact: true }),
          outputDir,
          'task-image-preview-detail'
        )
        assert.equal(await drawer.isVisible(), true, '关闭图片保留任务详情')
        await drawer.locator('.ant-drawer-close').click()
        for (const [url, name] of [
          [
            '/erp/task-board?q=图片预览&lane=exception',
            'task-image-preview-table',
          ],
          ['/erp/task-board?view=risk', 'task-image-preview-risk'],
        ]) {
          await page.goto(new URL(url, page.url()).href)
          await assertPreview(page, button, outputDir, name)
        }
        await assertLinkedItemsPreviewStability(page)
      },
    },
    {
      ...mobile,
      name: 'task-image-preview-mobile',
      beforeNavigate: async (page) => {
        await installPreviewImage(page)
        page.__previewTouchSession = await createMobileTouchSession(page)
      },
      verify: async (page) => {
        await page.getByRole('button', { name: '查看2 款产品', exact: true }).tap()
        const association = page.locator('.erp-task-linked-items-modal')
        const button = association.getByRole('button', { name: previewButtonName, exact: true })
        await button.waitFor()
        await assertPreview(
          page,
          button,
          outputDir,
          'task-image-preview-mobile',
          { touch: true }
        )
        await page.setViewportSize({ width: 320, height: 640 })
        await assertPreview(
          page,
          button,
          outputDir,
          'task-image-preview-mobile-narrow',
          { touch: true }
        )
        for (const failure of ['fail', 'corrupt']) {
          page.__previewProbe[failure] = true
          await button.click()
          await page
            .getByRole('alert')
            .filter({ hasText: '图片加载失败，请重试' })
            .waitFor()
          assert.equal(
            await page
              .getByRole('button', { name: '放大图片', exact: true })
              .isDisabled(),
            true
          )
          page.__previewProbe[failure] = false
          await page
            .getByRole('button', { name: '重新加载', exact: true })
            .click()
          await waitImage(page)
          await closePreview(page, button)
        }
        page.__previewProbe.hold = true
        const pending = page.waitForRequest(
          (request) =>
            request.url().endsWith('/rpc/attachment') &&
            !request.postDataJSON()?.params?.variant
        )
        await button.click()
        await pending
        await page
          .getByRole('status')
          .filter({ hasText: '正在加载图片' })
          .waitFor()
        await closePreview(page, button)
        const finished = page.waitForResponse(
          (response) =>
            response.url().endsWith('/rpc/attachment') &&
            !response.request().postDataJSON()?.params?.variant
        )
        page.__previewProbe.release()
        await finished
        assert.equal(
          await page.locator(stageSelector).count(),
          0,
          '迟到响应不能重新打开预览'
        )
        page.__previewProbe.hold = false
        await button.click()
        await waitImage(page)
        await closePreview(page, button)
        await assertAuxiliaryOnlyPreview(page, association)
      },
    },
    {
      ...financeMobile,
      name: 'mobile-task-document-same-image',
      workflowTaskFixtures: [
        comparisonTask,
        { ...comparisonTask, id: fixture.id + 1, task_code: 'STYLE-L1-PREVIEW-002', task_group: 'finance_followup', task_name: '补充收款凭证', display_context: { available: true, source_no: sourceNo, items: [] } },
        { ...comparisonTask, id: fixture.id + 2, task_code: 'STYLE-L1-PREVIEW-003', task_group: 'engineering_check', task_name: '工程专属事项', owner_role_key: 'engineering', assignee_id: 88 },
      ],
      verify: async (page) => {
        const search = mobileSearchPage(page)
        const input = search.getByRole('searchbox')
        await submitMobileListSearch(page, input, comparisonTask.task_name)
        const filter = page.getByRole('dialog', { name: '筛选任务', exact: true })
        await search.getByTestId('mobile-task-list-filter-trigger').tap()
        const statusFilter = filter.getByRole('group', { name: '任务状态筛选', exact: true }).getByRole('button', { name: /^阻塞/u })
        await statusFilter.tap()
        await filter.getByRole('button', { name: '关闭筛选', exact: true }).tap()
        const row = search.locator(`[data-mobile-task-id="${fixture.id}"]`)
        const galleryLabel = `查看${sourceNo}的 2 款产品图片`
        const image = row.getByRole('button', { name: galleryLabel, exact: true })
        const detail = page.getByTestId('mobile-task-detail-screen')
        const dueTime = (item) => item.locator('[data-task-time="due"] time').getAttribute('datetime')
        await image.locator('img').waitFor()
        await row.getByText(sourceNo, { exact: true }).waitFor()
        await row.getByText(/财务经办/u).waitFor()
        const due = await dueTime(row)
        assert.ok(due, '逐任务显示本任务的实际截止时间')
        const startTheme = await page.evaluate(() => getComputedStyle(document.body).colorScheme)
        await page.screenshot({ path: path.join(outputDir, 'same-image-task-list.png') })
        await image.tap()
        await waitImage(page)
        assert.equal(await detail.isVisible(), false, '触控图片不会打开任务详情')
        await closePreview(page, image)
        await row.getByRole('button', { name: '查看2 款产品', exact: true }).tap()
        const linked = page.locator('.erp-task-linked-items-modal')
        await linked.getByText(auxiliaryProductName, { exact: true }).waitFor()
        await linked.locator('.ant-modal-close').tap()
        await linked.waitFor({ state: 'hidden' })

        await page.setViewportSize({ width: 320, height: 844 })
        assert.equal(await row.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true, '长单号在 320px 任务卡内完整换行')
        await chooseMobileTaskDisplay(page, '按单据汇总', search)
        const summary = search.getByRole('region', { name: '按单据汇总的任务列表', exact: true })
        const groupRow = summary.locator(`[data-mobile-task-id="${fixture.id}"]`)
        const source = groupRow.getByRole('button', { name: `${sourceNo} 关联事项`, exact: true })
        const copy = groupRow.getByRole('button', { name: `复制单号 ${sourceNo}`, exact: true })
        const related = page.getByRole('dialog', { name: '单据关联事项', exact: true })
        await source.waitFor()
        await groupRow.getByText('收付款单 · 1 项匹配', { exact: true }).waitFor()
        await groupRow.getByText(comparisonTask.task_name, { exact: true }).waitFor()
        await groupRow.getByText('财务', { exact: true }).waitFor()
        await groupRow.getByText('财务经办', { exact: true }).waitFor()
        assert.equal(await dueTime(groupRow), due)
        for (const width of [440, 390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          await waitForFiniteAnimations(page)
          const [entry, action] = await Promise.all([source.boundingBox(), copy.boundingBox()])
          const gap = action.x - entry.x - entry.width
          assert(gap >= 3 && gap <= 5 && Math.abs(entry.y + entry.height / 2 - action.y - action.height / 2) <= 1,
            `${width}px 长单号与复制同排居中：${JSON.stringify({ entry, action })}`)
          assert(action.width >= 44 && action.height >= 44, `${width}px 单号复制的触区不足`)
          const wrap = await source.locator(':scope > span').filter({ hasText: sourceNo }).evaluate((node) => {
            const box = node.getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(node)
            const runs = [...range.getClientRects()]
            return {
              lines: new Set(runs.map((rect) => rect.top)).size,
              fits: runs.length > 0 && runs.every((rect) => rect.left >= box.left - 1 && rect.right <= box.right + 1),
            }
          })
          if (width === 320) assert(wrap.lines > 1, '320px 长单号在分配的宽度内换行')
          assert(wrap.fits, `${width}px 单号完整显示：${JSON.stringify(wrap)}`)
          assert.equal(await groupRow.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true, `${width}px 汇总卡片不横溢`)
          if (width === 390) await page.screenshot({ path: path.join(outputDir, 'same-image-document-summary-390.png') })
        }
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), startTheme)
        assert.equal(await groupRow.getByRole('button', { name: galleryLabel, exact: true }).count(), 0, '汇总仅展示该组所需的单据和任务摘要')
        await assertTaskCopy(page, copy, sourceNo)
        const copyFeedback = page.getByText(`单号 ${sourceNo}已复制`, { exact: true })
        await copyFeedback.waitFor()
        assert.equal(await related.isVisible(), false, '复制单号不打开关联事项')
        await page.screenshot({ path: path.join(outputDir, 'same-image-document-summary.png') })
        await page.getByRole('button', { name: `关闭「单号 ${sourceNo}已复制」提示`, exact: true }).tap()
        await copyFeedback.waitFor({ state: 'hidden' })

        await source.tap()
        const pending = related.getByRole('region', { name: '本单待处理', exact: true })
        await pending.getByText('补充收款凭证', { exact: true }).waitFor()
        assert.equal(await related.getByText('工程专属事项', { exact: true }).count(), 0)
        await pending.getByRole('button', { name: `打开 ${sourceNo} 的${comparisonTask.task_name}`, exact: true }).tap()
        await detail.waitFor()
        const detailImage = detail.getByRole('button', { name: galleryLabel, exact: true })
        await detailImage.tap()
        await waitImage(page)
        await closePreview(page, detailImage)
        await page.getByRole('button', { name: '返回搜索结果', exact: true }).tap()
        await pending.getByText(comparisonTask.task_name, { exact: true }).waitFor()
        await related.locator('.ant-drawer-close').tap()
        await related.waitFor({ state: 'hidden' })
        await source.and(page.locator(':focus')).waitFor()
        assert.equal(await input.inputValue(), comparisonTask.task_name)
        await search.getByTestId('mobile-task-list-filter-trigger').tap()
        await statusFilter.and(filter.getByRole('button', { pressed: true })).waitFor()
        await filter.getByRole('button', { name: '关闭筛选', exact: true }).tap()
        await chooseMobileTaskDisplay(page, '按任务', search)
        await image.locator('img').waitFor()
        assert.equal(new URL(page.url()).pathname, '/m/finance/tasks')
      },
    },
    ...['light', 'dark'].map((themeMode) => ({
      ...financeMobile,
      name: `mobile-finance-prototype-sample-${themeMode}`,
      themeMode,
      adminProfile: { ...financeMobile.adminProfile, display_name: prototypeTask.discovery.assignee_name },
      workflowTaskFixtures: [
        prototypeTask,
        {
          ...prototypeTask,
          id: prototypeTask.id - 1,
          task_code: 'F-PAYMENT-CHECK',
          task_name: '核对收付款凭证',
          task_group: 'finance_followup',
          created_at: prototypeCreated - 20,
          updated_at: prototypeCreated - 20,
          display_context: { available: true, source_no: prototypeSource, items: [] },
        },
      ],
      verify: async (page) => {
        const row = page.locator(`[data-task-code="${prototypeTask.task_code}"]`)
        const imageLabel = `查看${prototypeSource}的 2 款产品图片`
        const thumbnail = row.getByRole('button', { name: imageLabel, exact: true })
        await thumbnail.locator('img').waitFor()
        await row.getByText(prototypeTask.task_name, { exact: true }).waitFor()
        await row.getByText(/^模拟柔绒小熊 28cm/u).waitFor()
        await row.getByText('模拟财务员 A', { exact: false }).waitFor()
        await row.getByText('电脑办理', { exact: true }).waitFor()
        await row.getByText('SIM-PROD-BEAR-202612-DEMO-00000001', { exact: true }).waitFor()
        await row.getByText('SIM-SO-202612-DEMO-000000000000000001', { exact: true }).waitFor()
        assert.equal(Date.parse(await row.locator('[data-task-time="due"] time').getAttribute('datetime')), Date.parse(prototypeDue))
        await page.screenshot({ path: path.join(outputDir, `PAY-DEMO-001-${themeMode}-tasks.png`) })
        await thumbnail.tap()
        await waitImage(page)
        await closePreview(page, thumbnail)
        await row.getByRole('button', { name: '查看2 款产品', exact: true }).tap()
        const linked = page.getByRole('dialog', { name: '关联产品', exact: true })
        await linked.getByText('模拟长耳兔 32cm', { exact: true }).waitFor()
        await linked.getByText('SIM-PROD-RABBIT-202612-DEMO-00000002', { exact: true }).waitFor()
        await linked.locator('.ant-modal-close').tap()
        await linked.waitFor({ state: 'hidden' })

        await chooseMobileTaskDisplay(page, '按单据汇总')
        const summary = page.getByRole('region', { name: '按单据汇总的任务列表', exact: true })
        const source = summary.getByRole('button', { name: `${prototypeSource} 关联事项`, exact: true })
        await summary.getByText('收付款单 · 2 项匹配', { exact: true }).waitFor()
        await page.screenshot({ path: path.join(outputDir, `PAY-DEMO-001-${themeMode}-documents.png`) })
        await source.tap()
        const related = page.getByRole('dialog', { name: '单据关联事项', exact: true })
        const pending = related.getByRole('region', { name: '本单待处理', exact: true })
        await pending.getByText('核对收付款凭证', { exact: true }).waitFor()
        await pending.getByRole('button', { name: `打开 ${prototypeSource} 的${prototypeTask.task_name}`, exact: true }).tap()
        const detail = page.getByTestId('mobile-task-detail-screen')
        await detail.getByRole('button', { name: imageLabel, exact: true }).waitFor()
        await page.getByRole('button', { name: '返回单据汇总', exact: true }).tap()
        await pending.getByText(prototypeTask.task_name, { exact: true }).waitFor()
        await related.locator('.ant-drawer-close').tap()
        await related.waitFor({ state: 'hidden' })
        await source.and(page.locator(':focus')).waitFor()
        assert.equal(new URL(page.url()).pathname, '/m/finance/tasks')
      },
    })),
  ]
}
