import React from 'react'
import { Alert, Form } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import { getBOMImportDraftIssues, describeBOMImportIssues, describeBOMImportQuantity } from '../../utils/bomXlsxImport.mjs'
import { productReferenceLabel } from '../../utils/referenceSelectOptions.mjs'
import { BOMLossSource } from '../../../common/consts/statuses.generated.mjs'
import { bomLossSourceLabel } from '../../utils/bomSourceValues.mjs'

export default function BOMImportReviewSummary({ form, review, productOptions }) {
  const issues =
    Form.useWatch(getBOMImportDraftIssues, {
      form,
      preserve: true,
    }) || []
  const productID = Form.useWatch('product_id', { form, preserve: true })
  const quantityText = Form.useWatch('quantity_text', { form, preserve: true })
  if (!review) return null
  const quantityNotice = review.detailsOnly
    ? describeBOMImportQuantity(quantityText, review.quantityText)
    : ''
  const affectedRows = new Set(
    issues
      .filter((issue) => issue.scope === 'item')
      .flatMap((issue) => issue.itemIndexes)
  ).size
  const lossEvidence = review.lossEvidence || {}
  const lossSources = Object.values(BOMLossSource)
    .filter((kind) => Number(lossEvidence[kind]) > 0)
    .map((kind) => `${bomLossSourceLabel(kind)} ${lossEvidence[kind]} 行`)
  const productStatus = review.detailsOnly
    ? '沿用草稿产品和版本'
    : productID
      ? `已关联：${productReferenceLabel(productOptions, productID, { overviewNumbers: new Set([review.productCode]) })}`
      : '尚未关联'
  const issueText =
    issues.length > 0
      ? `请先${describeBOMImportIssues(issues)}${
          affectedRows > 0 ? `（涉及 ${affectedRows} 个部位）` : ''
        }`
      : '明细已全部关联，可保存草稿'

  return (
    <div
      className="erp-bom-import-review"
      data-bom-import-issue-count={issues.length}
      data-bom-import-product-status={productID ? 'matched' : 'unresolved'}
    >
      {issues.length > 0 ? (
        <Alert message={issueText} showIcon type="warning" />
      ) : (
        <span role="status">{issueText}</span>
      )}
      <div className="erp-bom-import-review__context">
        <div className="erp-bom-import-review__facts">
          <span>已读取 {review.rowCount} 条 BOM 明细</span>
          <span>原表产品 {review.productCode || review.productName || '未填写'}</span>
          <span>{productStatus}</span>
        </div>
        <SupplementalHelp
          label="导入详情"
          aria-label="查看导入详情"
          placement="bottom"
          content={
            <div className="erp-bom-import-review__details">
              <span><strong>来源</strong> {review.fileName} / {review.sheetName}</span>
              {lossSources.length > 0 && (
                <span><strong>损耗来源</strong> {lossSources.join('，')}</span>
              )}
              <span>系统自动匹配已有档案。未匹配的物料可手动选择，有权限时也可新建。同种物料只需关联一次。</span>
              <span>
                {review.detailsOnly
                  ? '此次导入不上传原文件，也不创建主数据。'
                  : '在当前浏览器解析文件。保存时只创建 BOM 草稿，来源文件名写入备注。不会自动上传原文件或创建主数据。'}
              </span>
            </div>
          }
        >
          导入详情
        </SupplementalHelp>
      </div>
      {quantityNotice ? <span className="erp-bom-import-review__quantity">{quantityNotice}</span> : null}
    </div>
  )
}
