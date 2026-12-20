import {
  buildColorCardDraftFromBOMVersion,
  buildMaterialDetailDraftFromBOMVersion,
  createWorkInstructionDraft,
  MATERIAL_DETAIL_TEMPLATE_KEY,
  COLOR_CARD_TEMPLATE_KEY,
  WORK_INSTRUCTION_TEMPLATE_KEY,
} from '../../data/engineeringPrintTemplates.mjs'

// 仅供目录和说明纸面使用。业务带值打印和新建空白模板都不引用示例资料。
const product = { id: 1, name: '蓝色毛绒熊 28cm', style_no: 'PT-028-A' }
const materials = [
  ['蓝色短毛绒', '面料', '58 英寸', '蓝', 'CL-1001'],
  ['蓝色长毛绒', '面料', '60 英寸', '蓝', 'CL-1002'],
  ['PP 棉', '填充料', '7D 中空', '白', 'FL-2001'],
  ['黑色绣花线', '辅料', '120D', '黑', 'TH-1101'],
  ['安全眼', '配件', '12 mm', '黑', 'AC-4001'],
].map(([name, category, spec, color, supplier_item_no], index) => ({
  id: index + 1,
  name,
  category,
  spec,
  color,
  supplier_item_no,
}))
const units = ['码', '米', '千克', '卷', '个'].map((name, index) => ({ id: index + 1, name }))
const companyName = '示例玩具厂'
const version = {
  product_id: 1,
  source_order_no: 'SO-DEMO-1201',
  quantity_text: '7900',
  spare_text: '100',
  maker: '制表人',
  designer: '设计师',
  hair_direction: '顺毛',
  items: [
    [1, 1, '身体前片', '0.2', '0', '常规底料', '热裁', '颜色按样板'],
    [2, 1, '耳外片', '0.042', '0.05', '顺毛', '热裁', '毛向朝外'],
    [2, 1, '尾巴', '0.006', '0.025', '顺毛', '热裁', '按样板核对'],
    [2, 1, '手掌', '0.0083', '0', '逆毛', '冷裁', '部位独立加工'],
    [2, 1, '耳内', '0.0106', '0', '顺毛', '热裁'],
    [1, 2, '脚底', '0.035', '0.02', '平铺纸样', '冷裁'],
    [3, 3, '填充', '0.086', '0.03', '称重', '充棉', '填充均匀'],
    [3, 3, '头部', '0.006', '0.025', '称重', '充棉'],
    [3, 3, '左臂', '0.0083', '0', '称重', '充棉'],
    [3, 3, '右臂', '0.0106', '0', '称重', '充棉'],
    [3, 3, '双脚', '0.0129', '0.025', '称重', '充棉'],
    [4, 4, '眼睛', '0.002', '0', '定位样板', '绣花'],
    [5, 5, '眼部', '2', '0', '定位治具', '装配'],
  ].map(([material_id, unit_id, position, quantity, loss_rate, process_base, process_method, note]) => ({
    material_id,
    unit_id,
    position,
    quantity,
    loss_rate,
    process_base,
    process_method,
    note,
    piece_count: '1',
  })),
}
const picture = (name) => ({
  name,
  mimeType: 'image/jpeg',
  dataURL: new URL(`../../data/bom-example-images/${name}.jpg`, import.meta.url).href,
})
const data = { products: [product], materials, units, companyName }
const detail = buildMaterialDetailDraftFromBOMVersion(version, data)
// 同一张示例图左右各一面，复用打印组件的裁切坐标分别放入两个产品图位。
detail.images.header_left = { ...picture('product'), crop: { left: 0, right: 50, top: 0, bottom: 0 } }
detail.images.header_right = { ...picture('product'), crop: { left: 50, right: 0, top: 0, bottom: 0 } }
const guideSamples = {
  [MATERIAL_DETAIL_TEMPLATE_KEY]: detail,
  [COLOR_CARD_TEMPLATE_KEY]: buildColorCardDraftFromBOMVersion(version, data),
  [WORK_INSTRUCTION_TEMPLATE_KEY]: createWorkInstructionDraft({
    companyName,
    productNo: product.style_no,
    productName: product.name,
    orderNo: version.source_order_no,
    processName: '车缝',
    images: { header: picture('product') },
    rows: [
      { type: 'title', text: '裁剪与组装', heightMm: 9 },
      {
        type: 'step',
        text: '裁剪前核对纸样与绒毛方向，左右裁片成对摆放。',
        images: [picture('cutting')],
        imageAreaHeightMm: 38,
        heightMm: 49,
      },
      {
        type: 'step',
        text: '沿缝线合片，预留翻口。翻面后检查耳朵位置与接缝。',
        images: [picture('sewing')],
        imageAreaHeightMm: 38,
        heightMm: 49,
      },
      {
        type: 'step',
        text: '分次填充并整形，检查左右对称，缝合返口。',
        images: [picture('stuffing')],
        imageAreaHeightMm: 38,
        heightMm: 49,
      },
      { type: 'text', text: '注意事项　按样板核对颜色、尺寸和填充均匀度。', heightMm: 12 },
    ],
  }),
}

export function printGuideSample(template) {
  return guideSamples[template.key] || template.sample
}
