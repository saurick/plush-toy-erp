import { RpcMethod } from '../../../common/consts/rpcMethods.generated.mjs'

const methods = RpcMethod.quality
export const inspectionGroups = [
  { value: 'ALL', label: '全部检验' },
  { value: 'INCOMING', label: '来料检验（IQC）', method: methods.LIST_QUALITY_INSPECTIONS },
  { value: 'OUTSOURCING_RETURN', label: '委外回货检验（OSP）', method: methods.LIST_OUTSOURCING_RETURN_QUALITY_INSPECTIONS },
  { value: 'PROCESS', label: '制程检验（IPQC）', method: methods.LIST_PRODUCTION_STAGE_QUALITY_INSPECTIONS, gates: ['CUT_PIECE', 'SHELL'] },
  { value: 'FINAL', label: '成品检验（FQC）', method: methods.LIST_PRODUCTION_STAGE_QUALITY_INSPECTIONS, gates: ['FINISHED_GOODS', 'SAMPLING', 'CUSTOMER_ACCEPTANCE'] },
  { value: 'FINISHED_GOODS', label: '客户出货验货', method: methods.LIST_FINISHED_GOODS_QUALITY_INSPECTIONS },
]

export const inspectionGroupLabels = Object.freeze(
  Object.fromEntries(inspectionGroups.map(({ value, label }) => [value, label]))
)

export function inspectionGroupForRecord(record) {
  if (record?.inspection_type !== 'PRODUCTION_STAGE') return record?.inspection_type
  if (record.gate_code === 'NEEDLE') return 'FINAL'
  return inspectionGroups.find(({ gates }) => gates?.includes(record.gate_code))?.value
}

export function inspectionGroupUsesStock(group) {
  return ['INCOMING', 'OUTSOURCING_RETURN', 'FINISHED_GOODS'].includes(group)
}
