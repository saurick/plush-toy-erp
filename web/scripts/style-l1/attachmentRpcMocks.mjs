async function loadSampleProductImage() {
  const bytes = await process.getBuiltinModule('node:fs/promises').readFile(
    new URL('../../../scripts/qa/fixtures/plush-products/cloud_bear.png', import.meta.url)
  )
  return { mime_type: 'image/png', content_base64: bytes.toString('base64') }
}

export async function installAttachmentRpcMocks(page, context, loadProductImage = loadSampleProductImage) {
  const { nowUnix } = context
  let workflowAttachment = {
    id: 1,
    owner_type: 'workflow_task',
    owner_id: 1,
    attachment_type: 'evidence',
    slot_key: null,
    file_name: 'style-l1-evidence.txt',
    mime_type: 'text/plain',
    file_size: 12,
    sha256: '0000000000000000000000000000000000000000000000000000000000000000',
    uploaded_by: 1,
    uploaded_by_username: 'demo_boss',
    note: null,
    withdrawn_at: null,
    withdrawn_by: null,
    withdrawn_by_username: null,
    withdrawal_reason: null,
    created_at: nowUnix(),
  }

  await page.route('**/rpc/attachment', async (route) => {
    const body = route.request().postDataJSON() || {}
    const { id = 'mock-id', method, params = {} } = body
    const attachment = {
      id: Number(params.id || 1),
      owner_type: params.owner_type || 'workflow_task',
      owner_id: Number(params.owner_id || 1),
      attachment_type: params.attachment_type || 'evidence',
      slot_key: params.slot_key || null,
      file_name: params.file_name || 'style-l1-evidence.txt',
      mime_type: params.mime_type || 'text/plain',
      file_size: Number(params.file_size || 12),
      sha256:
        '0000000000000000000000000000000000000000000000000000000000000000',
      uploaded_by: 1,
      uploaded_by_username: 'demo_boss',
      note: null,
      withdrawn_at: null,
      withdrawn_by: null,
      withdrawn_by_username: null,
      withdrawal_reason: null,
      created_at: nowUnix(),
    }
    let code = 0
    let message = 'OK'
    let data = {}
    switch (method) {
      case 'list_document_product_previews': {
        const productID = params.source_type === 'production_order' ? 301 : 1
        const knownID = params.source_type === 'production_order' ? 71 : 1
        data = { previews: (params.document_ids || []).map((documentID) => ({
          document_id: documentID,
          product_count: documentID === knownID ? 1 : 0,
          product_id: documentID === knownID ? productID : 0,
          product_name: documentID === knownID ? '样式产品' : '',
          product_code: documentID === knownID ? 'PROD-STYLE-L1' : '',
          style_no: documentID === knownID ? 'STYLE-L1' : '',
          customer_style_no: documentID === knownID ? 'CUSTOMER-STYLE-L1' : '',
        })) }
        break
      }
      case 'list_product_image_references':
        data = {
          images: (params.product_ids || []).map((product_id) => ({
            product_id,
            image_attachment_id: 0,
          })),
        }
        break
      case 'list_material_image_references':
        data = {
          images: (params.material_ids || []).map((material_id) => ({
            material_id,
            image_attachment_id: 0,
          })),
        }
        break
      case 'list_attachments':
        data = {
          attachments:
            attachment.owner_type === 'workflow_task'
              ? [workflowAttachment]
              : [],
        }
        break
      case 'upload_attachment':
        if (attachment.owner_type === 'workflow_task') {
          workflowAttachment = attachment
        }
        data = { attachment }
        break
      case 'withdraw_attachment':
        workflowAttachment = {
          ...workflowAttachment,
          withdrawn_at: nowUnix(),
          withdrawn_by: 1,
          withdrawn_by_username: 'demo_boss',
          withdrawal_reason: String(params.reason || '').trim(),
        }
        data = { attachment: workflowAttachment }
        break
      case 'clear_product_image':
        data = { cleared: true }
        break
      case 'download_attachment':
        if (Number(params.id) === 8801) {
          data = {
            attachment: {
              id: 8801,
              owner_type: 'product',
              owner_id: 7,
              ...await loadProductImage(),
            },
          }
          break
        }

        if (workflowAttachment.withdrawn_at) {
          code = 40010
          message = '附件已撤销，不能预览或下载'
        } else {
          data = {
            attachment: {
              ...workflowAttachment,
              content_base64: 'c3R5bGUtbDE=',
            },
          }
        }
        break
      default:
        code = 40010
        message = `未知 attachment 接口 method=${String(method || '')}`
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          code,
          message,
          data,
        },
      }),
    })
  })
}
