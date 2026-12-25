import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { rasterImageMimeType } from '../../src/erp/utils/rasterImageType.mjs'
import { openBusinessRecordDetails } from './businessDetailsScenarios.mjs'
import { installAdminRpcMocks } from './adminRpcMocks.mjs'

// 常规样图小于压缩阈值，补充图的不同文件内容在去重前必须保留。
const PRODUCT_IMAGE_PNG_BASE64 =
  readFileSync(new URL('../../../scripts/qa/fixtures/plush-products/views/pocket_elephant-detail.png', import.meta.url)).toString('base64')
const PRODUCT_IMAGE_LEGACY_MAX_BYTES = 5 * 1024 * 1024
const SINGLE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function createOversizedProductImageSourceBuffer() {
  return Buffer.concat([
    Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64'),
    Buffer.alloc(PRODUCT_IMAGE_LEGACY_MAX_BYTES),
  ])
}

function readProductImageCanvasMimeType(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    canvas.toBlob((blob) => resolve(blob?.type || ''), 'image/webp', 0.9)
  }))
}

function createDeferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function productImageAttachment(slotKey, id, fileName, nowUnix) {
  return {
    id,
    owner_type: 'product',
    owner_id: 1,
    attachment_type: 'product_image',
    slot_key: slotKey,
    file_name: fileName,
    mime_type: 'image/png',
    file_size: Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64').length,
    sha256: `${id}`.padStart(64, '0'),
    uploaded_by: 1,
    note: null,
    created_at: nowUnix,
  }
}

function createProductImageMockState() {
  const nowUnix = Math.floor(Date.now() / 1000)
  return {
    nextID: 103,
    calls: [],
    failList: false,
    failUploadFile: '',
    failAfterUploadFile: '',
    nextWriteGate: null,
    attachments: [
      productImageAttachment('primary', 101, '产品主图.png', nowUnix),
      productImageAttachment('secondary', 102, '产品辅图.png', nowUnix),
    ],
    attachmentContents: new Map([
      [101, PRODUCT_IMAGE_PNG_BASE64],
      [102, PRODUCT_IMAGE_PNG_BASE64],
    ]),
  }
}

async function installProductImageAttachmentMocks(page, state) {
  await page.route('**/rpc/attachment', async (route) => {
    const body = route.request().postDataJSON() || {}
    const { id = 'product-image-style-l1', method, params = {} } = body
    const isProductRequest =
      method === 'list_product_image_references' ||
      (method === 'list_attachments' && params.owner_type === 'product') ||
      (method === 'upload_attachment' && params.owner_type === 'product') ||
      method === 'clear_product_image' ||
      (method === 'download_attachment' &&
        state.attachments.some(
          (attachment) => attachment.id === Number(params.id || 0)
        ))
    if (!isProductRequest) {
      await route.fallback()
      return
    }

    state.calls.push({ method, params: { ...params } })
    if (method === 'list_attachments' && state.failList) {
      await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '读取失败' } } })
      return
    }
    if (method === 'upload_attachment' && state.failUploadFile && params.file_name === state.failUploadFile) {
      state.failUploadFile = ''
      await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '图片暂未保存' } } })
      return
    }
    if (
      state.nextWriteGate &&
      ['upload_attachment', 'clear_product_image'].includes(method)
    ) {
      const writeGate = state.nextWriteGate
      state.nextWriteGate = null
      await writeGate.promise
    }
    let data = {}
    if (method === 'list_product_image_references') {
      data = {
        images: params.product_ids.map((productID) => ({
          product_id: productID,
          image_attachment_id:
            state.attachments.find(
              (item) =>
                item.owner_id === productID && item.slot_key === 'primary'
            )?.id || 0,
        })),
      }
    } else if (method === 'list_attachments') {
      data = { attachments: state.attachments.map((item) => ({ ...item })) }
    } else if (method === 'upload_attachment') {
      const slot = params.slot_key === 'supplemental'
        ? Array.from({ length: 8 }, (_, index) => `supplemental_${index + 1}`).find((key) => !state.attachments.some((item) => item.slot_key === key))
        : params.slot_key
      if (!slot) {
        await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '补充图片已达上限' } } })
        return
      }
      const replacedAttachments = state.attachments.filter(
        (item) => item.slot_key === slot
      )
      const attachment = productImageAttachment(
        slot,
        state.nextID,
        params.file_name,
        Math.floor(Date.now() / 1000)
      )
      state.nextID += 1
      attachment.mime_type = params.mime_type
      attachment.file_size = Number(params.file_size || 0)
      attachment.sha256 = createHash('sha256').update(Buffer.from(params.content_base64, 'base64')).digest('hex')
      for (const replaced of replacedAttachments) {
        state.attachmentContents.delete(replaced.id)
      }
      state.attachmentContents.set(attachment.id, params.content_base64)
      state.attachments = [
        attachment,
        ...state.attachments.filter(
          (item) => item.slot_key !== slot
        ),
      ]
      if (params.file_name === state.failAfterUploadFile) {
        state.failAfterUploadFile = ''
        await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '保存结果未确认' } } })
        return
      }
      data = { attachment }
    } else if (method === 'clear_product_image') {
      const matches = (item) => params.id ? item.id === params.id : item.slot_key === params.slot_key
      for (const cleared of state.attachments.filter(
        matches
      )) {
        state.attachmentContents.delete(cleared.id)
      }
      state.attachments = state.attachments.filter(
        (item) => !matches(item)
      )
      data = { cleared: true }
    } else if (method === 'download_attachment') {
      data = {
        attachment: {
          ...state.attachments.find(
            (item) => item.id === Number(params.id || 0)
          ),
          content_base64: state.attachmentContents.get(Number(params.id || 0)),
        },
      }
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: { code: 0, message: 'OK', data },
      }),
    })
  })
}

async function openProductEditModal(page, assert) {
  const productRow = page
    .locator('.ant-table-row')
    .filter({ hasText: 'PROD-STYLE-L1' })
  await productRow.waitFor()
  assert.equal(await productRow.count(), 1, '产品列表应有且仅有一条目标记录')
  await openBusinessRecordDetails(page, 'PROD-STYLE-L1', '编辑产品')
  const modal = page.locator(
    '.erp-business-form-page:not([hidden])'
  )
  await modal.waitFor()
  await modal.getByText('产品图 1（主图）', { exact: true }).waitFor()
  await modal.getByText('产品图 2（辅图）', { exact: true }).waitFor()
  await modal.locator('.product-image-slots').scrollIntoViewIfNeeded()
  return modal
}

async function readProductImageSlotMetrics(modal) {
  return modal.locator('.product-image-slots').evaluate((section) => {
    const cards = Array.from(section.querySelectorAll('.product-image-slot'))
    const effectiveImageCount = cards.filter((card) =>
      Boolean(card.querySelector('img'))
    ).length
    const previewFailureCount = cards.filter((card) =>
      String(card.textContent || '').includes('缩略图加载失败')
    ).length
    const grid = section.querySelector('.product-image-slots__grid')
    const gridStyle = grid ? window.getComputedStyle(grid) : null
    return {
      cardCount: cards.length,
      effectiveImageCount,
      previewFailureCount,
      sectionClientWidth: section.clientWidth,
      sectionScrollWidth: section.scrollWidth,
      gridTemplateColumns: gridStyle?.gridTemplateColumns || '',
      cardLefts: cards.map((card) =>
        Math.round(card.getBoundingClientRect().x)
      ),
      cardWidths: cards.map((card) =>
        Math.round(card.getBoundingClientRect().width)
      ),
    }
  })
}

export function createProductImageSlotScenarios(deps) {
  const {
    assert,
    assertNoHorizontalOverflow,
    closeBusinessFormModal,
    customerRuntimeEffectiveSession,
    expectHeading,
    outputDir,
    path,
  } = deps

  let desktopState = createProductImageMockState()
  let mobileState = createProductImageMockState()
  let concurrentState = createProductImageMockState()
  let bomPrintState = createProductImageMockState()

  function addConcurrentSupplemental(slot, name) {
    const bytes = Buffer.concat([Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64'), Buffer.from([slot])])
    const row = productImageAttachment(`supplemental_${slot}`, concurrentState.nextID, name, Math.floor(Date.now() / 1000))
    concurrentState.nextID += 1
    row.sha256 = createHash('sha256').update(bytes).digest('hex')
    row.file_size = bytes.length
    concurrentState.attachments.push(row)
    concurrentState.attachmentContents.set(row.id, bytes.toString('base64'))
    return row
  }

  return [
    ...[
      { suffix: 'desktop', width: 1440, themeMode: 'light' },
      { suffix: 'dark', width: 1440, themeMode: 'dark' },
      { suffix: 'narrow', width: 390, themeMode: 'light' },
    ].map(({ suffix, width, themeMode }) => {
      let state
      return {
        name: `product-image-empty-failure-recovery-${suffix}`,
        path: '/erp/master/products',
        auth: 'admin',
        themeMode,
        effectiveSession: customerRuntimeEffectiveSession,
        viewport: { width, height: 900 },
        beforeNavigate: async (page) => {
          state = createProductImageMockState()
          state.attachments = []
          await installProductImageAttachmentMocks(page, state)
        },
        verify: async (page) => {
          await expectHeading(page, '产品档案')
          let form = await openProductEditModal(page, assert)
          const slots = form.locator('.product-image-slots')
          assert.equal(await slots.getByText('暂无图片', { exact: true }).count(), 2)
          assert.equal(await slots.getByRole('button', { name: /预览/u }).count(), 0)
          assert.equal(await slots.getByRole('button', { name: /清空/u }).count(), 0)
          await form.screenshot({ path: path.join(outputDir, `product-image-empty-${suffix}.png`) })
          await closeBusinessFormModal(page, form)

          const populated = createProductImageMockState()
          state.attachments = populated.attachments
          state.attachmentContents = new Map([[101, SINGLE_PIXEL_PNG], [102, 'bm90LWFuLWltYWdl']])
          state.failList = true
          form = await openProductEditModal(page, assert)
          await form.getByText('图片读取失败', { exact: true }).first().waitFor()
          assert.equal(await form.getByText('暂无图片', { exact: true }).count(), 0, '读取失败不能误报无图')
          for (const button of await form.getByRole('button', { name: /选择图片/u }).all()) {
            assert(await button.isDisabled())
          }
          assert.equal(await form.getByRole('button', { name: /选择图片/u }).count(), 2)
          state.failList = false
          await form.getByRole('button', { name: '重新加载', exact: true }).first().click()
          const primary = form.locator('.product-image-slot').filter({ hasText: '产品图 1（主图）' })
          const secondary = form.locator('.product-image-slot').filter({ hasText: '产品图 2（辅图）' })
          await primary.getByText('图片不可用', { exact: true }).waitFor()
          await secondary.getByText('图片加载失败', { exact: true }).waitFor()
          assert.equal(await form.locator('.product-image-slot__preview img').count(), 0)
          assert.equal(await form.getAttribute('data-unsaved'), 'false', '展示错误状态不能修改已保存附件')
          await form.screenshot({ path: path.join(outputDir, `product-image-failure-${suffix}.png`) })
          await primary.getByRole('button', { name: /预览/u }).click()
          const preview = page.getByRole('dialog', { name: '产品主图.png', exact: true })
          await preview.getByText('图片不可用', { exact: true }).waitFor()
          await preview.locator('.ant-modal-close').click()

          await primary.locator('input[type="file"]').setInputFiles({
            name: '单像素.png', mimeType: 'image/png', buffer: Buffer.from(SINGLE_PIXEL_PNG, 'base64'),
          })
          await page.getByText('图片尺寸过小，请选择可辨认的图片', { exact: true }).waitFor()
          assert.equal(await primary.getByText('保存产品后替换', { exact: true }).count(), 0)
          const blackImage = await page.evaluate(() => {
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 64
            canvas.getContext('2d').fillRect(0, 0, 64, 64)
            return canvas.toDataURL('image/png').split(',')[1]
          })
          await primary.locator('input[type="file"]').setInputFiles({
            name: '正常黑色图片.png', mimeType: 'image/png', buffer: Buffer.from(blackImage, 'base64'),
          })
          await primary.getByText('保存产品后替换', { exact: true }).waitFor()
          await primary.locator('img').evaluate((img) => img.decode())
          assert.equal(await primary.getByText('图片不可用', { exact: true }).count(), 0)
          await primary.locator('input[type="file"]').setInputFiles({
            name: '替换后的有效样品图片.jpg',
            mimeType: 'image/jpeg',
            buffer: readFileSync(new URL('../../../scripts/qa/fixtures/plush-products/pocket_elephant.jpg', import.meta.url)),
          })
          await primary.getByText('保存产品后替换', { exact: true }).waitFor()
          const replacement = primary.locator('img[src^="data:image/jpeg;"]')
          await replacement.evaluate((img) => img.decode())
          assert(await replacement.evaluate((img) => img.complete && img.naturalWidth === 1280 && img.naturalHeight === 1280))
          await secondary.getByRole('button', { name: /清空/u }).click()
          await secondary.getByText('暂无图片', { exact: true }).waitFor()
          assert.equal(await secondary.getByRole('button', { name: /预览/u }).count(), 0)
          assert.equal(state.calls.filter(({ method }) => ['upload_attachment', 'clear_product_image'].includes(method)).length, 0)
          const metrics = await readProductImageSlotMetrics(form)
          assert(metrics.sectionScrollWidth <= metrics.sectionClientWidth + 1)
          await closeBusinessFormModal(page, form)
          await assertNoHorizontalOverflow(page, `product-image-recovery-${suffix}`)
        },
      }
    }),
    {
      name: 'product-image-slots-desktop',
      path: '/erp/master/products',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        desktopState = createProductImageMockState()
        await installProductImageAttachmentMocks(page, desktopState)
      },
      verify: async (page) => {
        await expectHeading(page, '产品档案')
        let modal = await openProductEditModal(page, assert)
        await modal.getByText('产品主图.png', { exact: true }).waitFor()
        await modal.getByText('产品辅图.png', { exact: true }).waitFor()

        let metrics = await readProductImageSlotMetrics(modal)
        assert.equal(metrics.cardCount, 2, '产品编辑应固定显示两个图片槽')
        assert.equal(
          metrics.effectiveImageCount,
          2,
          '首次编辑应读取两张已保存产品图'
        )
        assert.equal(
          metrics.previewFailureCount,
          0,
          '已保存产品图应显示真实缩略图'
        )
        assert(
          metrics.sectionScrollWidth <= metrics.sectionClientWidth + 1,
          `桌面产品图片槽不应横向溢出: ${JSON.stringify(metrics)}`
        )

        const primarySlot = modal
          .locator('.product-image-slot')
          .filter({ hasText: '产品图 1（主图）' })
        const secondarySlot = modal
          .locator('.product-image-slot')
          .filter({ hasText: '产品图 2（辅图）' })
        await primarySlot.getByRole('button', { name: '清空' }).click()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(metrics.effectiveImageCount, 1, '清空主图后应保留一张辅图')
        await secondarySlot.getByRole('button', { name: '清空' }).click()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(metrics.effectiveImageCount, 0, '两个槽均可暂存为空')
        await primarySlot.getByRole('button', { name: '撤销清空' }).click()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(metrics.effectiveImageCount, 1, '主图可恢复到已保存状态')
        await secondarySlot.getByRole('button', { name: '撤销清空' }).click()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(
          metrics.effectiveImageCount,
          2,
          '两个槽均可恢复到已保存状态'
        )

        await primarySlot.locator('input[type="file"]').setInputFiles({
          name: '待取消主图.png',
          mimeType: 'image/png',
          buffer: Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64'),
        })
        await primarySlot.getByText('保存产品后替换', { exact: true }).waitFor()
        await modal.screenshot({
          path: path.join(outputDir, 'product-image-slots-desktop-pending.png'),
        })
        assert.equal(
          desktopState.calls.filter((call) =>
            ['upload_attachment', 'clear_product_image'].includes(call.method)
          ).length,
          0,
          '选择或清空图片时不得提前写附件接口'
        )
        assert.equal(await modal.getAttribute('data-unsaved'), 'true', '只修改产品图也必须标记未保存')
        await modal.getByRole('button', { name: '返回列表', exact: true }).click()
        await page.getByRole('button', { name: '继续编辑', exact: true }).click()
        await page.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
        await primarySlot.getByText('保存产品后替换', { exact: true }).waitFor()
        await closeBusinessFormModal(page, modal)
        assert.equal(
          desktopState.calls.filter((call) =>
            ['upload_attachment', 'clear_product_image'].includes(call.method)
          ).length,
          0,
          '取消产品编辑不得上传或清空产品图'
        )

        modal = await openProductEditModal(page, assert)
        await modal.getByText('产品主图.png', { exact: true }).waitFor()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(
          metrics.effectiveImageCount,
          2,
          '取消后再次打开产品仍应下载并显示两张已保存产品图'
        )
        assert.equal(
          desktopState.calls.filter(
            (call) =>
              call.method === 'download_attachment' && !call.params.variant
          ).length,
          4,
          '两次打开产品应分别读取两个固定图片槽的内容'
        )
        const savePrimarySlot = modal
          .locator('.product-image-slot')
          .filter({ hasText: '产品图 1（主图）' })
        const saveSecondarySlot = modal
          .locator('.product-image-slot')
          .filter({ hasText: '产品图 2（辅图）' })
        await savePrimarySlot.locator('input[type="file"]').setInputFiles({
          name: '超大新主图.png',
          mimeType: 'image/png',
          buffer: createOversizedProductImageSourceBuffer(),
        })
        await savePrimarySlot
          .getByText('保存产品后替换', { exact: true })
          .waitFor()
        await savePrimarySlot.getByText('已自动优化', { exact: true }).waitFor()
        await saveSecondarySlot.getByRole('button', { name: '清空' }).click()
        const writeGate = createDeferred()
        desktopState.nextWriteGate = writeGate
        try {
          await modal
            .locator('.erp-business-form-page__footer .ant-btn-primary')
            .click({ force: true })
          for (
            let attempt = 0;
            desktopState.nextWriteGate && attempt < 100;
            attempt += 1
          ) {
            await page.waitForTimeout(20)
          }
          assert.equal(
            desktopState.nextWriteGate,
            null,
            '产品保存应进入受控的产品图写入请求'
          )
          await page.waitForTimeout(50)
          const savingModalState = await page.evaluate(() => {
            const currentModal = Array.from(
              document.querySelectorAll(
                '.erp-business-form-page:not([hidden])'
              )
            ).find((element) => element.getBoundingClientRect().width > 0)
            const buttons = Array.from(
              currentModal?.querySelectorAll('.erp-business-form-page__footer button') || []
            )
            const cancelButton = buttons.find(
              (button) => button.textContent?.replace(/\s+/g, '') === '返回列表'
            )
            const closeButton = currentModal?.querySelector('.ant-modal-close')
            return {
              visible: Boolean(currentModal),
              buttonTexts: buttons.map((button) => button.textContent?.trim()),
              cancelDisabled: Boolean(cancelButton?.disabled),
              closeVisible: Boolean(
                closeButton && closeButton.getBoundingClientRect().width > 0
              ),
            }
          })
          assert(
            savingModalState.visible && savingModalState.cancelDisabled,
            `产品与图片保存期间应禁用取消按钮: ${JSON.stringify(savingModalState)}`
          )
          assert(
            !savingModalState.closeVisible,
            `产品与图片保存期间不应显示关闭按钮: ${JSON.stringify(savingModalState)}`
          )
          await page.keyboard.press('Escape')
          await page.waitForTimeout(50)
          assert(
            await modal.isVisible(),
            '产品与图片保存期间，取消按钮、关闭按钮和 ESC 都不得关闭弹窗'
          )
        } finally {
          writeGate.resolve()
        }
        await modal.waitFor({ state: 'hidden', timeout: 10_000 })
        const catalogImage = page
          .locator('.ant-table-tbody .erp-product-identity img')
          .first()
        const snapshotMimeType = await readProductImageCanvasMimeType(page)
        assert.ok(['image/webp', 'image/png'].includes(snapshotMimeType))
        const optimizedFileName = `超大新主图.${snapshotMimeType.split('/')[1]}`
        await page.waitForFunction((mimeType) =>
          document
            .querySelector('.ant-table-tbody .erp-product-identity img')
            ?.getAttribute('src')
            ?.startsWith(`data:${mimeType};`), snapshotMimeType)
        assert.ok(
          (await catalogImage.getAttribute('src')).startsWith(`data:${snapshotMimeType};`),
          'saving the replacement must refresh the catalog thumbnail'
        )

        const writeCalls = desktopState.calls.filter((call) =>
          ['upload_attachment', 'clear_product_image'].includes(call.method)
        )
        assert.deepEqual(
          writeCalls.map(({ method, params }) => ({
            method,
            owner_type: params.owner_type,
            attachment_type: params.attachment_type,
            owner_id: params.owner_id,
            slot_key: params.slot_key,
          })),
          [
            {
              method: 'upload_attachment',
              owner_type: 'product',
              attachment_type: 'product_image',
              owner_id: 1,
              slot_key: 'primary',
            },
            {
              method: 'clear_product_image',
              owner_type: undefined,
              attachment_type: undefined,
              owner_id: 1,
              slot_key: 'secondary',
            },
          ],
          '保存产品后才应按固定槽写入主图并清空辅图'
        )
        const uploadCall = writeCalls.find(
          (call) => call.method === 'upload_attachment'
        )
        assert.equal(
          uploadCall.params.file_name,
          optimizedFileName,
          '优化后文件名必须匹配当前浏览器实际输出的格式'
        )
        assert.equal(uploadCall.params.mime_type, snapshotMimeType)
        assert(
          Number(uploadCall.params.file_size || 0) > 0 &&
            Number(uploadCall.params.file_size || 0) <= 1024 * 1024,
          `自动优化后的产品图应在 1MiB 快照预算内: ${uploadCall.params.file_size}`
        )
        const uploadedImageBytes = Buffer.from(
          uploadCall.params.content_base64,
          'base64'
        )
        assert.equal(
          uploadedImageBytes.length,
          Number(uploadCall.params.file_size),
          '上传声明大小必须与实际解码内容一致'
        )
        assert.equal(
          rasterImageMimeType(uploadedImageBytes),
          snapshotMimeType,
          '上传内容的文件签名必须匹配声明格式'
        )

        modal = await openProductEditModal(page, assert)
        await modal.getByText(optimizedFileName, { exact: true }).waitFor()
        metrics = await readProductImageSlotMetrics(modal)
        assert.equal(
          metrics.effectiveImageCount,
          1,
          '超大源图保存后重新打开，应显示新主图并保持辅图已清空'
        )
        assert.equal(
          metrics.previewFailureCount,
          0,
          '新主图重新打开时应显示真实缩略图'
        )
        assert.equal(
          desktopState.calls.filter(
            (call) =>
              call.method === 'download_attachment' && !call.params.variant
          ).length,
          6,
          '保存后的回读和第三次打开都应下载当前主图'
        )
        await closeBusinessFormModal(page, modal)
        await assertNoHorizontalOverflow(page, 'product-image-slots-desktop')
      },
    },
    {
      name: 'product-image-supplemental',
      path: '/erp/master/products',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1180, height: 760 },
      beforeNavigate: async (page) => {
        desktopState = createProductImageMockState()
        await installProductImageAttachmentMocks(page, desktopState)
      },
      verify: async (page) => {
        await expectHeading(page, '产品档案')
        let form = await openProductEditModal(page, assert)
        await form.getByText('产品主图.png', { exact: true }).waitFor()
        let extra = form.getByRole('region', { name: '补充图片' })
        const files = Array.from({ length: 9 }, (_, index) => ({
          name: `补充图${index === 7 ? 7 : index + 1}.png`,
          mimeType: 'image/png',
          buffer: index === 0
            ? createOversizedProductImageSourceBuffer()
            : Buffer.concat([Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64'), Buffer.from([index])]),
        }))
        const optimizedCopy = { ...files[0], name: '不同文件名.png', buffer: Buffer.concat([files[0].buffer, Buffer.from([1])]) }
        const choose = async (selection) => {
          const event = page.waitForEvent('filechooser')
          await extra.getByRole('button', { name: '添加补充图片' }).click()
          const chooser = await event
          assert.equal(chooser.isMultiple(), true)
          await chooser.setFiles(selection)
        }
        await choose(files)
        await extra.getByRole('alert').getByText('还可添加 8 张，本次选图去重后仍超出上限，请减少选择后重试。').waitFor()
        await extra.getByText('0 / 8', { exact: true }).waitFor()
        await choose([files[1], { name: '损坏.png', mimeType: 'image/png', buffer: Buffer.from('not an image') }])
        await extra.getByRole('alert').getByText(/损坏\.png/u).waitFor()
        await extra.getByText('0 / 8', { exact: true }).waitFor()
        await choose([files[1], { ...files[0], name: '错标格式.jpg', mimeType: 'image/jpeg' }])
        await extra.getByRole('alert').getByText(/错标格式\.jpg.*实际格式与扩展名不符/u).waitFor()
        await extra.getByText('0 / 8', { exact: true }).waitFor()
        await choose(files.slice(0, 7))
        await extra.getByText('7 / 8', { exact: true }).waitFor()
        await choose([optimizedCopy, files[7], { ...files[7], name: '同批重复.png' }])
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        await extra.getByText('已跳过 2 张重复图片。', { exact: true }).waitFor()
        assert.equal(await extra.getByRole('button', { name: '预览：补充图7.png', exact: true }).count(), 2)
        assert.equal(await extra.getByRole('button', { name: '已达上限' }).isDisabled(), true)
        assert.equal(desktopState.calls.some((call) => call.method === 'upload_attachment'), false)
        await extra.getByRole('button', { name: '移除：补充图2.png' }).click()
        await extra.getByText('7 / 8', { exact: true }).waitFor()
        await choose([files[1], files[8]])
        await extra.getByRole('alert').getByText(/还可添加 1 张/u).waitFor()
        await extra.getByRole('button', { name: '撤销', exact: true }).click()
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        assert.equal(await extra.getByRole('alert').count(), 0)
        desktopState.failUploadFile = '补充图2.png'
        await form.getByRole('button', { name: '保存产品', exact: true }).click()
        await form.getByRole('button', { name: '重试保存', exact: true }).waitFor()
        assert.equal(desktopState.attachments.filter((item) => item.slot_key.startsWith('supplemental_')).length, 1)
        await form.getByRole('button', { name: '重试保存', exact: true }).click()
        await form.waitFor({ state: 'hidden', timeout: 15000 })
        const snapshotMimeType = await readProductImageCanvasMimeType(page)
        assert.ok(['image/webp', 'image/png'].includes(snapshotMimeType))
        const optimizedFileName = `补充图1.${snapshotMimeType.split('/')[1]}`
        const optimizedWrites = desktopState.calls.filter((call) => call.method === 'upload_attachment' && call.params.file_name === optimizedFileName)
        assert.equal(optimizedWrites.length, 1)
        const optimizedParams = optimizedWrites[0].params
        const optimizedBytes = Buffer.from(optimizedParams.content_base64, 'base64')
        assert.equal(optimizedParams.mime_type, snapshotMimeType)
        assert.equal(rasterImageMimeType(optimizedBytes), snapshotMimeType)
        assert.equal(optimizedParams.file_size, optimizedBytes.length)
        assert.ok(optimizedBytes.length > 0 && optimizedBytes.length <= 1024 * 1024)
        assert.equal(desktopState.attachments.length, 10)
        form = await openProductEditModal(page, assert)
        extra = form.getByRole('region', { name: '补充图片' })
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        const existing = desktopState.attachments.find((item) => item.file_name === '补充图2.png')
        assert.equal(desktopState.calls.some((call) => call.method === 'download_attachment' && call.params.id === existing.id && call.params.variant === 'thumbnail'), true)
        assert.equal(desktopState.calls.some((call) => call.method === 'download_attachment' && call.params.id === existing.id && !call.params.variant), false)
        await extra.getByRole('button', { name: '预览：补充图2.png' }).click()
        const preview = page.getByRole('dialog', { name: '补充图2.png' })
        await preview.waitFor()
        assert.equal(desktopState.calls.some((call) => call.method === 'download_attachment' && call.params.id === existing.id && !call.params.variant), true)
        await preview.locator('.ant-modal-close').press('Escape')
        await preview.waitFor({ state: 'hidden' })
        await page.setViewportSize({ width: 393, height: 700 })
        await extra.getByRole('button', { name: '移除：补充图2.png' }).click()
        await extra.getByText('7 / 8', { exact: true }).waitFor()
        const writes = desktopState.calls.filter((call) => ['clear_product_image', 'upload_attachment'].includes(call.method)).length
        await choose([optimizedCopy, { ...files[1], name: '重选原图.png' }])
        await extra.getByText('已跳过 1 张重复图片。已恢复 1 张原图片。', { exact: true }).waitFor()
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        assert.equal(desktopState.calls.filter((call) => ['clear_product_image', 'upload_attachment'].includes(call.method)).length, writes)
        await extra.getByRole('button', { name: '移除：补充图2.png' }).click()
        await extra.getByText('7 / 8', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'product-image-supplemental-narrow')
        await form.getByRole('button', { name: '保存产品', exact: true }).click()
        await form.waitFor({ state: 'hidden', timeout: 15000 })
        assert.equal(desktopState.calls.some((call) => call.method === 'clear_product_image' && call.params.id === existing.id && !call.params.slot_key), true)
        assert.equal(desktopState.attachments.find((item) => item.slot_key === 'primary').id, 101)
        assert.equal(desktopState.attachments.find((item) => item.slot_key === 'secondary').id, 102)
      },
    },
    {
      name: 'product-image-supplemental-concurrency',
      path: '/erp/master/products',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1180, height: 760 },
      beforeNavigate: async (page) => {
        concurrentState = createProductImageMockState()
        for (let slot = 1; slot <= 7; slot += 1) addConcurrentSupplemental(slot, `旧补充图${slot}.png`)
        await installProductImageAttachmentMocks(page, concurrentState)
      },
      verify: async (page) => {
        await expectHeading(page, '产品档案')
        let form = await openProductEditModal(page, assert)
        let extra = form.getByRole('region', { name: '补充图片' })
        await extra.getByText('7 / 8', { exact: true }).waitFor()
        await extra.getByLabel('选择多张补充图片').setInputFiles({
          name: '当前窗口.png',
          mimeType: 'image/png',
          buffer: Buffer.concat([Buffer.from(PRODUCT_IMAGE_PNG_BASE64, 'base64'), Buffer.from([99])]),
        })
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        const other = addConcurrentSupplemental(8, '另一窗口.png')
        const replaced = concurrentState.attachments.find((item) => item.slot_key === 'supplemental_7')
        const uploadCalls = () => concurrentState.calls.filter((call) => call.method === 'upload_attachment' && call.params.file_name === '当前窗口.png')
        await form.getByRole('button', { name: '保存产品', exact: true }).click()
        await extra.getByRole('alert').getByText(/含待保存图片超出上限 1 张/u).waitFor()
        await extra.getByText('9 / 8', { exact: true }).waitFor()
        await extra.getByText('另一窗口.png', { exact: true }).waitFor()
        await extra.locator('.product-image-supplemental__item').filter({ hasText: '当前窗口.png' }).getByText('待保存', { exact: true }).waitFor()
        assert.equal(uploadCalls().length, 1)
        const lists = concurrentState.calls.filter((call) => call.method === 'list_attachments').length
        const reread = page.waitForResponse((response) => response.url().endsWith('/rpc/attachment') && response.request().method() === 'POST' && response.request().postDataJSON()?.method === 'list_attachments')
        await form.getByRole('button', { name: '重试保存', exact: true }).click()
        await reread
        await form.getByRole('button', { name: '重试保存', exact: true }).waitFor()
        assert.equal(concurrentState.calls.filter((call) => call.method === 'list_attachments').length, lists + 1)
        assert.equal(uploadCalls().length, 1, 'over-limit retry only reads the current gallery')
        await page.setViewportSize({ width: 393, height: 700 })
        await assertNoHorizontalOverflow(page, 'product-image-supplemental-conflict')
        const fitsGallery = await extra.evaluate((section) => section.scrollWidth <= section.clientWidth + 1)
        assert.equal(fitsGallery, true, 'the refreshed gallery and quota warning fit inside the narrow editor')
        await extra.getByRole('alert').scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(outputDir, 'product-image-supplemental-conflict.png') })
        await extra.getByRole('button', { name: '移除：旧补充图7.png' }).click()
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        concurrentState.failAfterUploadFile = '当前窗口.png'
        await form.getByRole('button', { name: '保存产品', exact: true }).click()
        await form.waitFor({ state: 'hidden', timeout: 15000 })
        assert.equal(uploadCalls().length, 2, 'the confirmed attachment must not be uploaded again after readback')
        assert.equal(concurrentState.attachments.some((item) => item.id === other.id), true)
        assert.equal(concurrentState.attachments.some((item) => item.id === replaced.id), false)
        assert.equal(concurrentState.calls.filter((call) => call.method === 'clear_product_image' && call.params.id === replaced.id).length, 1)
        form = await openProductEditModal(page, assert)
        extra = form.getByRole('region', { name: '补充图片' })
        await extra.getByText('8 / 8', { exact: true }).waitFor()
        await extra.getByText('当前窗口.png', { exact: true }).waitFor()
        await extra.getByText('另一窗口.png', { exact: true }).waitFor()
        await closeBusinessFormModal(page, form)
      },
    },
    {
      name: 'product-image-slots-mobile',
      path: '/erp/master/products',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 390, height: 844 },
      beforeNavigate: async (page) => {
        mobileState = createProductImageMockState()
        await installProductImageAttachmentMocks(page, mobileState)
      },
      verify: async (page) => {
        await expectHeading(page, '产品档案')
        const modal = await openProductEditModal(page, assert)
        await modal.getByText('产品主图.png', { exact: true }).waitFor()
        const metrics = await readProductImageSlotMetrics(modal)
        assert.equal(metrics.cardCount, 2, '移动端仍应保留两个固定图片槽')
        assert.equal(
          metrics.effectiveImageCount,
          2,
          '移动端应读取两张已保存产品图'
        )
        assert.equal(
          new Set(metrics.cardLefts).size,
          1,
          `移动端两个图片槽应为单列布局: ${JSON.stringify(metrics)}`
        )
        assert(
          metrics.sectionScrollWidth <= metrics.sectionClientWidth + 1,
          `移动端产品图片槽不应横向溢出: ${JSON.stringify(metrics)}`
        )
        await modal.screenshot({
          path: path.join(outputDir, 'product-image-slots-mobile.png'),
        })
        await assertNoHorizontalOverflow(page, 'product-image-slots-mobile')
        await closeBusinessFormModal(page, modal)
      },
    },
    {
      name: 'product-image-bom-print-snapshot',
      path: '/erp/purchase/material-bom',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        bomPrintState = createProductImageMockState()
        await page.addInitScript(() => {
          const originalSetItem = Storage.prototype.setItem
          Storage.prototype.setItem = function setItem(key, value) {
            if (
              String(key || '').startsWith(
                '__plush_erp_print_workspace_draft__:'
              )
            ) {
              throw new DOMException('quota exceeded', 'QuotaExceededError')
            }
            return originalSetItem.call(this, key, value)
          }
        })
        await installProductImageAttachmentMocks(page, bomPrintState)
      },
      verify: async (page) => {
        await expectHeading(page, '物料清单（BOM）')
        const bomRow = page
          .locator('.ant-table-row')
          .filter({ hasText: 'BOM-STYLE-L1' })
          .first()
        await bomRow.waitFor()
        await bomRow.locator('input[type="checkbox"]').check({ force: true })

        const printButton = page.getByRole('button', {
          name: '打印物料明细',
        })
        await printButton.waitFor()
        assert.equal(
          await printButton.isDisabled(),
          false,
          '选中 BOM 且拥有打印权限时应允许生成物料明细草稿'
        )

        const [popup] = await Promise.all([
          page.waitForEvent('popup', { timeout: 10_000 }),
          printButton.click(),
        ])
        await installAdminRpcMocks(popup, {
          baseURL: new URL(page.url()).origin,
        })
        try {
          await popup.waitForLoadState('domcontentloaded')
          const paper = popup.locator('.erp-material-detail-paper')
          await paper.waitFor({ state: 'visible', timeout: 15_000 })
          const imageSlots = paper.locator(
            '.erp-material-detail-paper__images .erp-engineering-print-image-slot'
          )
          assert.equal(
            await imageSlots.count(),
            2,
            '物料明细应保留两个产品图槽'
          )
          const productImages = imageSlots.locator('img')
          assert.equal(
            await productImages.count(),
            2,
            'localStorage 满额降级后，BOM 打印草稿仍应显示产品主图和辅图快照'
          )
          for (let index = 0; index < 2; index += 1) {
            assert.match(
              (await productImages.nth(index).getAttribute('src')) || '',
              /^data:image\/png;base64,/u,
              `产品图 ${index + 1} 应已冻结为打印草稿 data URL`
            )
          }
          await popup.screenshot({
            path: path.join(outputDir, 'product-image-bom-print-paper.png'),
            fullPage: true,
          })
        } finally {
          if (!popup.isClosed()) {
            await popup.close()
          }
        }

        const readCalls = bomPrintState.calls.filter((call) =>
          ['list_attachments', 'download_attachment'].includes(call.method)
        )
        const listCalls = readCalls.filter(
          (call) => call.method === 'list_attachments'
        )
        assert.equal(
          listCalls.length,
          1,
          'BOM 打印应只读取一次关联产品图片列表'
        )
        assert.deepEqual(
          {
            owner_type: listCalls[0].params.owner_type,
            owner_id: listCalls[0].params.owner_id,
            attachment_type: listCalls[0].params.attachment_type,
          },
          {
            owner_type: 'product',
            owner_id: 1,
            attachment_type: 'product_image',
          },
          'BOM 打印必须按关联产品和产品图片类型读取'
        )
        assert.deepEqual(
          readCalls
            .filter(
              (call) =>
                call.method === 'download_attachment' && !call.params.variant
            )
            .map((call) => Number(call.params.id || 0))
            .sort((left, right) => left - right),
          [101, 102],
          'BOM 打印应下载两个固定产品图片槽并冻结为草稿快照'
        )
        await assertNoHorizontalOverflow(
          page,
          'product-image-bom-print-snapshot'
        )

        bomPrintState.attachmentContents.set(101, SINGLE_PIXEL_PNG)
        bomPrintState.attachmentContents.set(102, 'bm90LWFuLWltYWdl')
        const [invalidPopup] = await Promise.all([
          page.waitForEvent('popup', { timeout: 10_000 }),
          printButton.click(),
        ])
        await installAdminRpcMocks(invalidPopup, { baseURL: new URL(page.url()).origin })
        try {
          const invalidPaper = invalidPopup.locator('.erp-material-detail-paper')
          await invalidPaper.getByText('不可用', { exact: true }).waitFor()
          await invalidPaper.getByText('加载失败', { exact: true }).waitFor()
          assert.equal(await invalidPaper.locator('[data-print-image-error]').count(), 2)
          await invalidPopup.getByRole('button', { name: /下载 PDF/u }).click()
          await invalidPopup.getByText('有图片无法使用，请更换或清空后再输出。', { exact: true }).waitFor()
          await invalidPopup.screenshot({ path: path.join(outputDir, 'product-image-print-unavailable.png') })
        } finally {
          if (!invalidPopup.isClosed()) await invalidPopup.close()
        }
      },
    },
  ]
}
